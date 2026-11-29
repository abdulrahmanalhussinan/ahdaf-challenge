'use strict';
/* شاشة التحدي (التلفزيون/اللابتوب) — هي "الخادم": تمسك حالة اللعبة وتوزعها على الجوالات */
(function () {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = AC.esc, LS = AC.LS, B = AC.bidi, N = AC.num;
  const FRESH_MS = 6 * 3600 * 1000;
  const MAX_PLAYERS = 80;
  const READ_MS = 3500;     // وقت قراءة السؤال قبل ما تطلع الخيارات
  const REVEAL_MS = 7000;   // عرض الجواب الصح
  const BOARD_MS = 7000;    // الترتيب بين الأسئلة
  const GRACE_MS = 500;
  const COUNTS = [10, 15, 20], LIMITS = [15, 20, 30];
  const DEP_COLORS = ['#C6A0FF', '#3DD9C1', '#FFB547', '#FF8FA8', '#7FB2FF', '#F5E06B', '#B6F09C', '#FFFFFF'];

  const stage = $('#stage'), view = $('#view'), top = $('#top'), ctrl = $('#ctrl'), sheet = $('#sheet');
  let S, room, token, peer = null, peerTries = 0, netState = 'connecting';
  const conns = new Map();
  const online = new Set();

  const ICON = {
    play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.2-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>',
    next: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M5 6v12l9-6zM15 6h3v12h-3z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>',
    stop: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>',
    full: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
    snd: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/></svg>',
    mute: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M17 9l4 6M21 9l-4 6"/></svg>',
    phone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    cross: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    again: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v4.5h4.5"/></svg>',
  };

  /* ═════════════ الحالة ═════════════ */
  function freshState(prev) {
    return {
      v: 1, phase: 'lobby', game: 0,
      pack: (prev && prev.pack) || 'ahdaf', count: (prev && prev.count) || 10, limit: (prev && prev.limit) || 20,
      players: [], qs: [], qi: -1, q: null, qStart: 0, answers: {}, phaseEnd: 0, paused: false,
    };
  }
  const newRoomCode = () => String(1000 + Math.floor(Math.random() * 9000));

  function boot() {
    const saved = LS.get('ahc_save', null);
    if (saved && saved.S && saved.room && Date.now() - saved.t < FRESH_MS) {
      S = saved.S; room = saved.room; token = saved.token || AC.uid(10);
    } else {
      S = freshState(saved && saved.S); room = newRoomCode(); token = AC.uid(10);
    }
    save();
  }
  let saveT = null;
  function save() { LS.set('ahc_save', { t: Date.now(), S, room, token }); }
  function saveSoon() { clearTimeout(saveT); saveT = setTimeout(save, 250); }
  function commit() { S.v++; saveSoon(); renderSoon(); syncSoon(); }

  /* ═════════════ بنك الأسئلة ═════════════ */
  function hash(s) { let h = 5381; for (const ch of String(s)) h = ((h << 5) + h + ch.codePointAt(0)) | 0; return (h >>> 0).toString(36); }
  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  const mineText = () => LS.get('ahc_mine_text', '');
  const mineQs = () => parseMine(mineText()).qs;

  function packs() {
    const list = PACKS.map(p => ({ id: p.id, name: p.name, sub: p.sub, n: p.qs.length }));
    list.push({ id: 'mix', name: 'منوّع', sub: 'شوي من كل الأقسام', n: PACKS.reduce((n, p) => n + p.qs.length, 0) });
    const m = mineQs().length;
    list.push({ id: 'mine', name: 'أسئلتي', sub: m ? 'أسئلة كتبتها بنفسك' : 'اكتب أسئلتك للفريق', n: m });
    return list;
  }
  const packName = id => (packs().find(p => p.id === id) || {}).name || '';

  function bankFor(id) {
    if (id === 'mine') return mineQs().map(q => Object.assign({ id: 'mine-' + hash(q.q + q.a.join('|')) }, q));
    const ps = id === 'mix' ? PACKS : PACKS.filter(p => p.id === id);
    const out = [];
    ps.forEach(p => p.qs.forEach(q => out.push(Object.assign({ id: p.id + '-' + hash(q.q) }, q))));
    return out;
  }
  function toRoundQ(b) {
    if (b.tf) return { id: b.id, text: b.q, opts: ['صح', 'خطأ'], ans: b.ok ? 0 : 1, tf: true };
    const idx = shuffle(b.a.map((_, i) => i));
    return { id: b.id, text: b.q, opts: idx.map(i => b.a[i]), ans: idx.indexOf(0) };
  }
  function pickQs(id, n) {
    const bank = bankFor(id);
    let used = LS.get('ahc_used', []);
    let pool = bank.filter(q => !used.includes(q.id));
    if (pool.length < Math.min(n, bank.length)) {
      const ids = new Set(bank.map(q => q.id));
      used = used.filter(x => !ids.has(x));
      pool = bank.slice();
    }
    shuffle(pool);
    const chosen = pool.slice(0, Math.min(n, pool.length));
    LS.set('ahc_used', used.concat(chosen.map(q => q.id)).slice(-500));
    return chosen.map(toRoundQ);
  }

  /* ═════════════ مجرى اللعبة ═════════════ */
  const onlinePlayers = () => S.players.filter(p => online.has(p.id));
  function sorted() { return S.players.slice().sort((a, b) => b.score - a.score || b.ok - a.ok || a.t - b.t); }
  function rankPlayers() {
    S.players.forEach(p => {
      p.prevRank = p.rank || 0;
      p.rank = 1 + S.players.filter(o => o.score > p.score).length;
    });
  }
  function depStats() {
    const m = new Map();
    S.players.forEach(p => {
      const d = p.dep || 'أخرى';
      if (!m.has(d)) m.set(d, { name: d, n: 0, sum: 0 });
      const o = m.get(d); o.n++; o.sum += p.score;
    });
    return [...m.values()].map(o => Object.assign(o, { avg: Math.round(o.sum / o.n) })).sort((a, b) => b.avg - a.avg || b.n - a.n);
  }
  function depColor(name) {
    const i = AC.DEPS.indexOf(name);
    if (i >= 0) return DEP_COLORS[i];
    return DEP_COLORS[6 + (hash(name).charCodeAt(0) % 2)];
  }

  function start() {
    if (!S.players.length) { toast('ننتظر أول لاعب يدخل'); return; }
    const qs = pickQs(S.pack, S.count);
    if (!qs.length) { toast(S.pack === 'mine' ? 'اكتب أسئلتك أول' : 'ما فيه أسئلة'); return; }
    S.qs = qs; S.game++; S.qi = -1;
    S.players.forEach(p => { p.score = 0; p.ok = 0; p.streak = 0; p.last = null; p.rank = 0; p.prevRank = 0; });
    SFX.play('start');
    nextQ();
  }
  function nextQ() {
    S.qi++;
    if (S.qi >= S.qs.length) { toFinal(); return; }
    S.q = S.qs[S.qi]; S.answers = {};
    S.phase = 'q'; S.qStart = Date.now() + READ_MS; S.paused = false;
    SFX.play('question');
    commit();
  }
  function reveal() {
    if (S.phase !== 'q') return;
    const q = S.q, limitMs = S.limit * 1000;
    S.players.forEach(p => {
      const a = S.answers[p.id];
      if (a && a.c === q.ans) {
        const pts = Math.round(500 + 500 * Math.max(0, 1 - a.ms / limitMs));
        p.score += pts; p.ok++; p.streak++; p.last = { ok: true, pts, c: a.c };
      } else { p.streak = 0; p.last = { ok: false, pts: 0, c: a ? a.c : -1 }; }
    });
    rankPlayers();
    S.phase = 'reveal'; S.phaseEnd = Date.now() + REVEAL_MS;
    SFX.play('reveal');
    commit();
  }
  function toBoard() { S.phase = 'board'; S.phaseEnd = Date.now() + BOARD_MS; SFX.play('board'); commit(); }
  function toFinal() { if (S.phase !== 'final') { rankPlayers(); S.phase = 'final'; S.q = null; S.paused = false; SFX.play('win'); commit(); } }
  function next() {
    if (S.phase === 'lobby') return start();
    if (S.phase === 'q') { if (Date.now() < S.qStart) { S.qStart = Date.now(); commit(); } else reveal(); return; }
    if (S.phase === 'reveal') return S.qi >= S.qs.length - 1 ? toFinal() : toBoard();
    if (S.phase === 'board') return nextQ();
  }
  function togglePause() {
    if (S.phase === 'lobby' || S.phase === 'final') return;
    S.paused = !S.paused;
    if (!S.paused && (S.phase === 'reveal' || S.phase === 'board')) S.phaseEnd = Math.max(S.phaseEnd, Date.now() + 2500);
    commit();
  }
  function toLobby(keepPlayers) {
    const players = keepPlayers ? S.players.map(p => ({ id: p.id, name: p.name, dep: p.dep, t: p.t, score: 0, ok: 0, streak: 0 })) : [];
    const g = S.game;
    S = Object.assign(freshState(S), { players, game: g });
    commit();
  }

  function act(a, d) {
    switch (a) {
      case 'start': if (S.phase === 'lobby') { applySet(d); start(); } return;
      case 'set': if (S.phase === 'lobby') { applySet(d); commit(); } return;
      case 'next': return next();
      case 'pause': return togglePause();
      case 'end': if (S.phase !== 'lobby') toFinal(); return;
      case 'again': toLobby(true); return;
      case 'lobby': toLobby(true); return;
      case 'kick': S.players = S.players.filter(p => p.id !== d.pid); commit(); return;
      case 'mine': {
        const text = String(d.text || '').slice(0, 20000);
        LS.set('ahc_mine_text', text);
        if (parseMine(text).qs.length) S.pack = 'mine';
        commit(); return;
      }
      case 'newRoom': room = newRoomCode(); token = AC.uid(10); save(); restartPeer(); commit(); return;
    }
  }
  function applySet(d) {
    if (!d) return;
    if (d.pack && packs().some(p => p.id === d.pack)) S.pack = d.pack;
    if (COUNTS.includes(+d.count)) S.count = +d.count;
    if (LIMITS.includes(+d.limit)) S.limit = +d.limit;
  }

  /* الساعة: تقرر متى ينكشف الجواب ومتى ننتقل */
  let lastSec = -1;
  setInterval(() => {
    const now = Date.now();
    if (S.phase === 'q') {
      const end = S.qStart + S.limit * 1000;
      const on = onlinePlayers();
      const all = on.length > 0 && on.every(p => S.answers[p.id]);
      if (now >= end + GRACE_MS || (now >= S.qStart && all)) { reveal(); return; }
      tickQ(now);
    } else if ((S.phase === 'reveal' || S.phase === 'board') && !S.paused && now >= S.phaseEnd) next();
  }, 120);

  function tickQ(now) {
    const v = $('.qwrap');
    if (!v) return;
    const reading = now < S.qStart;
    v.classList.toggle('reading', reading);
    v.classList.toggle('open', !reading);
    const rb = $('.ready i', v);
    if (rb) rb.style.width = reading ? (100 * (1 - (S.qStart - now) / READ_MS)).toFixed(1) + '%' : '100%';
    const lim = S.limit * 1000;
    const left = reading ? lim : Math.max(0, S.qStart + lim - now);
    const sec = Math.ceil(left / 1000);
    const num = $('.timer .num', v), fg = $('.timer .fg', v), tm = $('.timer', v);
    if (num && num.textContent !== String(sec)) num.textContent = sec;
    if (fg) fg.style.strokeDashoffset = (C_LEN * (1 - left / lim)).toFixed(1);
    if (tm) tm.classList.toggle('low', !reading && sec <= 5);
    if (!reading && sec <= 5 && sec >= 1 && sec !== lastSec) SFX.play('tock');
    lastSec = sec;
  }
  const C_R = 88, C_LEN = 2 * Math.PI * C_R;

  /* ═════════════ الشبكة (PeerJS) ═════════════ */
  function setNet(s) { netState = s; renderTop(); }
  function startPeer() {
    setNet('connecting');
    let p;
    try { p = new Peer(AC.PREFIX + room, { debug: 1 }); }
    catch (e) { setNet('bad'); return; }
    peer = p;
    p.on('open', () => { if (peer !== p) return; peerTries = 0; setNet('ok'); });
    p.on('connection', c => { if (peer === p) onConn(c); });
    p.on('disconnected', () => {
      if (peer !== p || p.destroyed) return;
      setNet('connecting');
      setTimeout(() => { if (peer === p && !p.destroyed && p.disconnected) { try { p.reconnect(); } catch (e) { } } }, 1500);
    });
    p.on('error', e => {
      if (peer !== p) return;
      const t = e && e.type;
      if (t === 'unavailable-id') {
        try { p.destroy(); } catch (_) { }
        peerTries++;
        if (peerTries > 10) { room = newRoomCode(); peerTries = 0; save(); renderSoon(true); }
        setTimeout(() => { if (peer === p) startPeer(); }, 2500);
        return;
      }
      if (t === 'peer-unavailable') return;
      if (t === 'browser-incompatible') { setNet('bad'); return; }
      setNet('connecting');
      setTimeout(() => {
        if (peer !== p) return;
        if (p.destroyed) startPeer();
        else if (p.disconnected) { try { p.reconnect(); } catch (_) { try { p.destroy(); } catch (__) { } startPeer(); } }
      }, 3000);
    });
  }
  function restartPeer() {
    const old = peer; peer = null;
    if (old) try { old.destroy(); } catch (e) { }
    conns.clear(); online.clear();
    startPeer();
    renderSoon(true);
  }
  function onConn(conn) {
    const rec = { conn, role: null, pid: null };
    conns.set(conn.connectionId, rec);
    conn.on('data', d => { try { onData(rec, d); } catch (e) { console.error(e); } });
    const drop = () => { conns.delete(conn.connectionId); refreshOnline(); };
    conn.on('close', drop);
    conn.on('error', drop);
  }
  function refreshOnline() {
    online.clear();
    for (const r of conns.values()) if (r.pid && r.conn.open) online.add(r.pid);
    renderSoon(); syncSoon();
  }
  function send(rec, msg) { try { if (rec.conn.open) rec.conn.send(msg); } catch (e) { } }

  function onData(rec, d) {
    if (!d || typeof d !== 'object') return;
    switch (d.t) {
      case 'ping': send(rec, { t: 'pong' }); return;
      case 'hello':
        if (d.role === 'host') {
          if (d.token !== token) { send(rec, { t: 'denied' }); return; }
          rec.role = 'host';
        } else {
          rec.role = 'player';
          rec.pid = String(d.pid || '').slice(0, 24) || null;
        }
        refreshOnline();
        sendView(rec);
        return;
      case 'join': {
        if (rec.role !== 'player' || !rec.pid) return;
        const name = String(d.name || '').replace(/\s+/g, ' ').trim().slice(0, 18);
        const dep = String(d.dep || '').replace(/\s+/g, ' ').trim().slice(0, 24) || 'أخرى';
        if (!name) return;
        const p = S.players.find(x => x.id === rec.pid);
        if (p) { p.name = name; p.dep = dep; }
        else {
          if (S.players.length >= MAX_PLAYERS) { send(rec, { t: 'full' }); return; }
          S.players.push({ id: rec.pid, name, dep, t: Date.now(), score: 0, ok: 0, streak: 0, last: null, rank: 0, prevRank: 0 });
          if (S.phase !== 'lobby') rankPlayers();
          SFX.play('join');
        }
        refreshOnline(); commit();
        return;
      }
      case 'leave': {
        if (rec.role !== 'player') return;
        S.players = S.players.filter(x => x.id !== rec.pid); commit();
        return;
      }
      case 'answer': {
        if (rec.role !== 'player' || S.phase !== 'q' || d.qi !== S.qi || d.g !== S.game) return;
        const now = Date.now();
        if (now < S.qStart || now > S.qStart + S.limit * 1000 + GRACE_MS) return;
        if (!S.players.some(x => x.id === rec.pid) || S.answers[rec.pid]) return;
        const c = d.c | 0;
        if (c < 0 || c >= S.q.opts.length) return;
        S.answers[rec.pid] = { c, ms: now - S.qStart };
        SFX.play('answer');
        commit();
        return;
      }
      case 'act':
        if (rec.role === 'host' && typeof d.a === 'string') act(d.a, d);
        return;
    }
  }

  /* ═════════════ اللي يشوفه كل جوال ═════════════ */
  function qPublic(withAns) {
    const q = S.q;
    if (!q) return null;
    const now = Date.now();
    const o = {
      key: S.game + ':' + S.qi, text: q.text, opts: q.opts, tf: !!q.tf, limit: S.limit,
      readMs: Math.max(0, S.qStart - now), leftMs: Math.max(0, S.qStart + S.limit * 1000 - now),
      nAns: Object.keys(S.answers).length,
    };
    if (withAns || S.phase !== 'q') {
      o.ans = q.ans;
      o.dist = q.opts.map((_, i) => Object.values(S.answers).filter(a => a.c === i).length);
    }
    return o;
  }
  function viewCommon() {
    return {
      v: S.v, phase: S.phase, room, game: S.game, qi: S.qi, total: S.qs.length,
      nPlayers: S.players.length, nOnline: onlinePlayers().length, paused: S.paused, packName: packName(S.pack),
    };
  }
  function viewPlayer(pid) {
    const v = viewCommon();
    const me = S.players.find(p => p.id === pid);
    v.me = me ? { name: me.name, dep: me.dep, score: me.score, rank: me.rank, streak: me.streak, last: me.last, ok: me.ok } : null;
    if (S.phase === 'q' || S.phase === 'reveal') {
      v.q = qPublic(false);
      v.mine = S.answers[pid] ? S.answers[pid].c : null;
    }
    if (S.phase !== 'lobby') {
      const ds = depStats(), di = me ? ds.findIndex(x => x.name === me.dep) : -1;
      v.dep = di >= 0 ? { rank: di + 1, of: ds.length, avg: ds[di].avg } : null;
    }
    if (S.phase === 'final') {
      v.top = sorted().slice(0, 3).map(p => ({ name: p.name, dep: p.dep, score: p.score }));
      const d0 = depStats()[0];
      v.topDep = d0 ? { name: d0.name, avg: d0.avg, n: d0.n } : null;
    }
    return v;
  }
  function viewHost() {
    const v = viewCommon();
    v.players = sorted().map(p => ({ id: p.id, name: p.name, dep: p.dep, score: p.score, on: online.has(p.id), ans: !!S.answers[p.id] }));
    v.pack = S.pack; v.count = S.count; v.limit = S.limit;
    v.packs = packs(); v.counts = COUNTS; v.limits = LIMITS;
    v.mineText = mineText();
    if (S.q && (S.phase === 'q' || S.phase === 'reveal')) v.q = qPublic(true);
    return v;
  }
  function sendView(rec) {
    if (!rec.role) return;
    send(rec, { t: 'view', v: rec.role === 'host' ? viewHost() : viewPlayer(rec.pid) });
  }
  let syncT = null;
  function syncSoon() {
    if (syncT) return;
    syncT = setTimeout(() => { syncT = null; for (const rec of conns.values()) sendView(rec); }, 15);
  }

  /* ═════════════ الرسم ═════════════ */
  const baseUrl = () => location.protocol === 'file:' ? AC.PUBLIC : new URL('.', location.href).href;
  const joinUrl = () => baseUrl() + 'play.html?r=' + room;
  const hostUrl = () => baseUrl() + 'play.html?r=' + room + '&h=' + token;
  const shortUrl = () => baseUrl().replace(/^https?:\/\//, '').replace(/\/$/, '');

  let renderQ = false, forceScene = false;
  function renderSoon(force) { if (force) forceScene = true; if (renderQ) return; renderQ = true; requestAnimationFrame(() => { renderQ = false; render(); }); }

  let sceneKey = '';
  function render() {
    const key = S.phase + '|' + S.qi + '|' + S.game + '|' + room;
    if (key !== sceneKey || forceScene) {
      forceScene = false; sceneKey = key;
      view.innerHTML = sceneHTML();
      view.firstElementChild && view.firstElementChild.classList.add('in');
      if (S.phase === 'q') { lastSec = -1; tickQ(Date.now()); }
    }
    updateScene();
    renderTop();
    renderCtrl();
  }

  function renderTop() {
    const net = netState === 'ok' ? '' : netState === 'bad'
      ? '<span class="chip warn">المتصفح ما يدعم الاتصال</span>'
      : '<span class="chip"><i class="dot wait"></i>نتصل…</span>';
    let mid = '';
    if (S.phase === 'q' || S.phase === 'reveal' || S.phase === 'board') {
      const steps = S.qs.map((_, i) => `<i class="${i < S.qi || (i === S.qi && S.phase !== 'q') ? 'done' : i === S.qi ? 'now' : ''}"></i>`).join('');
      mid = `<span class="qno">السؤال ${S.qi + 1} <span class="of">من ${S.qs.length}</span></span><span class="steps">${steps}</span>`;
    } else if (S.phase === 'final') mid = `<span class="qno">النتيجة النهائية</span>`;
    const paused = S.paused ? '<span class="chip warn">موقوف مؤقتًا</span>' : '';
    const joinChip = S.phase === 'lobby' ? '' : `<span class="chip">ادخل بالرمز <b>${room}</b></span>`;
    top.innerHTML = `
      <img class="logo" src="assets/logo-white.svg" alt="أهداف">
      <span class="sep"></span>
      <span class="what">تحدي أهداف</span>
      <div class="mid">${mid}</div>
      <div class="end">${net}${paused}${joinChip}<span class="chip">${AC.players(S.players.length)}</span></div>`;
  }

  function renderCtrl() {
    const b = (a, label, icon, cls = '', kbd = '') => `<button data-a="${a}" class="${cls}">${icon || ''}<span>${label}</span>${kbd ? `<kbd>${kbd}</kbd>` : ''}</button>`;
    let h = '';
    if (S.phase === 'lobby') h = b('host', 'جوال المقدم', ICON.phone) + b('mine', 'أسئلتي', '');
    else if (S.phase === 'final') h = b('again', 'تحدي جديد', ICON.again, 'pri') + b('lobby', 'البداية', '');
    else h = b('next', 'التالي', ICON.next, 'pri', 'مسافة') + b('pause', S.paused ? 'كمّل' : 'إيقاف مؤقت', S.paused ? ICON.play : ICON.pause) + b('end', 'إنهاء التحدي', ICON.stop);
    h += b('snd', SFX.muted ? 'الصوت مقفل' : 'الصوت', SFX.muted ? ICON.mute : ICON.snd) + b('full', 'ملء الشاشة', ICON.full, '', 'F');
    if (ctrl.innerHTML !== h) ctrl.innerHTML = h;
  }

  function sceneHTML() {
    switch (S.phase) {
      case 'lobby': return lobbyHTML();
      case 'q': return qHTML(false);
      case 'reveal': return qHTML(true);
      case 'board': return boardHTML();
      case 'final': return finalHTML();
    }
    return '';
  }

  /* ───── البداية ───── */
  function lobbyHTML() {
    return `<div class="lobby">
      <section class="main">
        <span class="kicker">لعبة الفريق</span>
        <h1 class="title">تحدي أهداف</h1>
        <p class="lead">امسح الباركود من جوالك، اختر قسمك، وجاوب أسرع من الكل.</p>
        <p class="lbl">اختر الأسئلة</p>
        <div class="packs" id="packs"></div>
        <div class="opts-row">
          <div><p class="lbl">عدد الأسئلة</p><div class="seg" id="counts">${COUNTS.map(n => `<button data-count="${n}">${n}</button>`).join('')}</div></div>
          <div><p class="lbl">وقت كل سؤال</p><div class="seg" id="limits">${LIMITS.map(n => `<button data-limit="${n}">${n} ثانية</button>`).join('')}</div></div>
        </div>
        <div class="go"><button class="btn-go" id="go" data-a="start">${ICON.play}<span>ابدأ التحدي</span></button><span class="hint" id="gohint"></span></div>
      </section>
      <aside class="side">
        <div class="join">
          <div class="qr">${AC.qrSvg(joinUrl())}</div>
          <div class="t">
            <b>امسح وادخل</b>
            <span>صوّر الباركود بكاميرا جوالك</span>
            <div class="code"><small>رمز الغرفة</small>${room}</div>
          </div>
          <div class="url"><span>أو افتح الرابط واكتب الرمز</span><bdi dir="ltr">${esc(shortUrl())}</bdi></div>
        </div>
        <div class="who"><div class="h"><h3>في التحدي</h3><span class="cnt" id="cnt">0</span></div><div class="names" id="names"></div><div class="deps-mini" id="depsmini"></div></div>
      </aside>
    </div>`;
  }
  let lastNames = '';
  function updateLobby() {
    const ps = packs();
    const ph = ps.map(p => `<button class="pack ${p.id === S.pack ? 'on' : ''} ${p.n ? '' : 'empty'}" data-pack="${p.id}">
        <span class="n">${esc(p.name)}</span><span class="s">${esc(p.sub)}</span>
        <span class="c">${p.n ? AC.qs(p.n) : 'ما فيه أسئلة بعد'}</span>
        ${p.id === 'mine' ? '<span class="ed" data-a="mine">اكتب أو عدّل</span>' : ''}
      </button>`).join('');
    const pk = $('#packs'); if (pk && pk.innerHTML !== ph) pk.innerHTML = ph;
    $$('#counts button').forEach(b => b.classList.toggle('on', +b.dataset.count === S.count));
    $$('#limits button').forEach(b => b.classList.toggle('on', +b.dataset.limit === S.limit));
    const go = $('#go'), hint = $('#gohint');
    const ok = S.players.length > 0 && (S.pack !== 'mine' || mineQs().length > 0);
    if (go) go.disabled = !ok;
    if (hint) hint.innerHTML = !S.players.length ? 'ننتظر أول لاعب يدخل…' : S.pack === 'mine' && !mineQs().length ? 'اكتب أسئلتك أول' : 'أو اضغط <kbd>مسافة</kbd>';
    const cnt = $('#cnt'); if (cnt) cnt.textContent = S.players.length;
    const names = $('#names');
    if (names) {
      let h;
      if (!S.players.length) h = `<div class="empty"><b>ما دخل أحد للحين</b>امسحوا الباركود من جوالاتكم، وكل واحد يختار قسمه.</div>`;
      else {
        const MAX = 34, list = S.players.slice().sort((a, b) => b.t - a.t);
        h = list.slice(0, MAX).map(p => `<span class="nm ${online.has(p.id) ? '' : 'off'}" style="--c:${depColor(p.dep)}"><i></i>${esc(p.name)}</span>`).join('');
        if (list.length > MAX) h += `<span class="nm more">و${list.length - MAX} غيرهم</span>`;
      }
      if (h !== lastNames) { names.innerHTML = h; lastNames = h; }
      const dm = $('#depsmini');
      if (dm) {
        const ds = depStats();
        const dh = ds.length ? ds.map(d => `<span style="--c:${depColor(d.name)}"><i></i>${esc(d.name)} <b>${d.n}</b></span>`).join('') : '';
        if (dm.innerHTML !== dh) dm.innerHTML = dh;
        dm.hidden = !ds.length;
      }
    }
  }

  /* ───── السؤال والجواب ───── */
  function qSize(t) { const n = String(t).length; return n <= 34 ? 80 : n <= 56 ? 70 : n <= 80 ? 60 : n <= 110 ? 52 : 46; }
  function oSize(opts) { const n = Math.max(...opts.map(o => String(o).length)); return n <= 12 ? 60 : n <= 20 ? 52 : n <= 30 ? 44 : n <= 42 ? 38 : 32; }
  function qHTML(rv) {
    const q = S.q;
    const dist = rv ? q.opts.map((_, i) => Object.values(S.answers).filter(a => a.c === i).length) : null;
    const opts = q.opts.map((o, i) => {
      const c = AC.OPT[i];
      const cls = rv ? (i === q.ans ? 'yes' : 'no') : '';
      return `<div class="opt ${cls}" style="--c:${c.c};--ink2:${c.ink}">
        <span class="k">${q.tf ? (i === 0 ? ICON.check : ICON.cross) : c.k}</span>
        <span class="tx" style="font-size:${oSize(q.opts)}px">${B(o)}</span>
        ${rv ? `<span class="cnt"><b>${dist[i]}</b><small>${dist[i] === 1 ? 'واحد' : 'جواب'}</small></span>` : ''}
        ${rv && i === q.ans ? `<span class="ck">${ICON.check}</span>` : ''}
      </div>`;
    }).join('');
    const ql = `السؤال ${S.qi + 1} · ${esc(packName(S.pack))}`;
    const timer = rv ? '' : `<div class="timer"><svg viewBox="0 0 200 200"><circle class="tr" cx="100" cy="100" r="${C_R}"/><circle class="fg" cx="100" cy="100" r="${C_R}" stroke-dasharray="${C_LEN.toFixed(1)}" stroke-dashoffset="0"/></svg><span class="num">${S.limit}</span></div>`;
    let line = '';
    if (rv) {
      const right = S.players.filter(p => S.answers[p.id] && S.answers[p.id].c === q.ans);
      const fast = right.slice().sort((a, b) => S.answers[a.id].ms - S.answers[b.id].ms)[0];
      line = `<div class="rvline">
        <span class="chip solid">جاوبوا صح <b>${right.length}</b> من ${S.players.length}</span>
        ${fast ? `<span class="chip">أسرع جواب صح: <b>${esc(fast.name)}</b> · ${(S.answers[fast.id].ms / 1000).toFixed(1)} ثانية</span>` : '<span class="chip">ولا أحد جابها</span>'}
      </div>`;
    } else {
      line = `<div class="waitline"><span id="anscount"></span><span class="dots" id="ansdots"></span></div>`;
    }
    return `<div class="qwrap ${rv ? 'rv' : 'reading'}">
      <div class="qcard"><img class="mark" src="assets/mark-white.svg" alt="">
        <div class="ql">${ql}</div>
        <h2 style="font-size:${rv ? Math.min(qSize(q.text), 60) : qSize(q.text)}px">${B(q.text)}</h2>
        ${timer}${rv ? '' : '<div class="ready"><i></i></div>'}
      </div>
      <div class="answers ${q.opts.length === 2 ? 'two' : ''}">${opts}</div>
      ${line}
    </div>`;
  }
  function updateQ() {
    const ac = $('#anscount');
    if (!ac) return;
    const n = Object.keys(S.answers).length;
    const h = `جاوب <b>${n}</b> من ${S.players.length}`;
    if (ac.innerHTML !== h) ac.innerHTML = h;
    const dots = $('#ansdots');
    if (dots && S.players.length <= 40) {
      const dh = S.players.map(p => `<i class="${S.answers[p.id] ? 'on' : ''}"></i>`).join('');
      if (dots.innerHTML !== dh) dots.innerHTML = dh;
    }
  }

  /* ───── الترتيب ───── */
  function rowHTML(p, max, i, opt = {}) {
    const mv = p.prevRank && p.rank ? p.prevRank - p.rank : 0;
    const delta = p.last && p.last.pts ? `+${N(p.last.pts)}` : '+0';
    return `<div class="row ${p.rank === 1 && !opt.noTop ? 'top1' : ''}" style="animation-delay:${i * 0.07}s">
      <i class="fill" style="width:${max && p.score ? Math.max(3, 100 * p.score / max) : 0}%"></i>
      <span class="r">${p.rank}</span>
      <span class="nmx"><b>${esc(p.name)}</b><span style="--c:${depColor(p.dep)}"><i></i>${esc(p.dep)}</span></span>
      ${opt.noDelta ? '' : `<span class="mv ${mv > 0 ? 'up' : mv < 0 ? 'dn' : ''}">${mv > 0 ? '▲' + mv : mv < 0 ? '▼' + (-mv) : ''}</span><span class="dl ${p.last && p.last.pts ? '' : 'z'}">${delta}</span>`}
      <span class="pt">${N(p.score)}</span>
    </div>`;
  }
  function depRowsHTML(ds, limit) {
    const max = ds.length ? ds[0].avg : 0;
    return ds.slice(0, limit).map((d, i) => `<div class="row ${i === 0 && d.avg > 0 ? 'top1' : ''}" style="animation-delay:${0.2 + i * 0.07}s">
      <i class="fill" style="width:${max && d.avg ? Math.max(3, 100 * d.avg / max) : 0}%"></i>
      <span class="r">${i + 1}</span>
      <span class="nmx"><b>${esc(d.name)}</b><span style="--c:${depColor(d.name)}"><i></i>${AC.players(d.n)}</span></span>
      <span class="pt">${N(d.avg)}</span>
    </div>`).join('');
  }
  function boardHTML() {
    const list = sorted(), max = list.length ? list[0].score : 0;
    const ds = depStats();
    return `<div class="board">
      <section class="panel"><h3>الترتيب <small>بعد ${AC.qs(S.qi + 1)} من ${S.qs.length}</small></h3>
        <div class="rows">${list.slice(0, 8).map((p, i) => rowHTML(p, max, i)).join('')}</div>
      </section>
      <section class="panel dep"><h3>الأقسام <small>متوسط النقاط</small></h3>
        <div class="rows">${depRowsHTML(ds, 7)}</div>
        <p class="note">نحسب المتوسط عشان القسم الصغير ينافس القسم الكبير بعدل.</p>
      </section>
    </div>`;
  }

  /* ───── النهاية ───── */
  function finalHTML() {
    const list = sorted(), ds = depStats();
    const pd = (p, n) => p
      ? `<div class="pd p${n}"><span class="pr">${n}</span><span class="pn">${esc(p.name)}</span><span class="pdep">${esc(p.dep)}</span><span class="ps">${N(p.score)}</span></div>`
      : `<div class="pd p${n} ghost"><span class="pr">${n}</span></div>`;
    const d0 = ds[0];
    const rest = list.slice(3, 11);
    return `<div class="final">
      <section class="left">
        <div class="podium">${pd(list[1], 2)}${pd(list[0], 1)}${pd(list[2], 3)}</div>
      </section>
      <aside class="side">
        ${d0 ? `<div class="champ"><img class="mark" src="assets/mark-white.svg" alt=""><div class="ql">القسم البطل</div><b>${esc(d0.name)}</b><span>متوسط ${N(d0.avg)} نقطة · ${AC.players(d0.n)}</span></div>` : ''}
        <section class="panel"><h3>بقية الترتيب</h3><div class="rows">${rest.length ? rest.map((p, i) => rowHTML(p, 0, i, { noDelta: true, noTop: true })).join('') : '<p class="lead" style="font-size:28px">هذا كل اللاعبين.</p>'}</div></section>
      </aside>
    </div>`;
  }

  function updateScene() {
    if (S.phase === 'lobby') updateLobby();
    else if (S.phase === 'q') updateQ();
  }

  /* ═════════════ النوافذ ═════════════ */
  function openHost() {
    sheet.innerHTML = `<div class="box hostq"><button class="x" data-a="close">×</button>
      <div class="qr">${AC.qrSvg(hostUrl())}</div>
      <div><h3>جوال المقدم</h3><p>امسح هذا الباركود من جوالك وتتحكم في التحدي منه: تختار الأسئلة، تبدأ، تنتقل، وتوقف.</p>
      <p style="font-weight:700;color:#4C0192">هذا للمقدم فقط، لا تعرضه للاعبين.</p></div></div>`;
    sheet.hidden = false;
  }
  function openEditor() {
    sheet.innerHTML = `<div class="box ed"><button class="x" data-a="close">×</button>
      <h3>أسئلتي</h3>
      <p>كل سطر سؤال. اكتب السؤال، بعده الجواب الصح، بعده الخيارات الغلط، وافصل بينها بالخط <b>|</b> (من خيارين إلى أربعة).</p>
      <div class="ex">مثال: <code>وش أول عميل اشتغلنا معه هالسنة؟ | الجواب الصح | خيار غلط | خيار غلط</code></div>
      <textarea id="mineTa" spellcheck="false" placeholder="اكتب أسئلتك هنا، كل سؤال في سطر"></textarea>
      <div class="bar"><span class="st" id="mineSt"></span><button class="cancel" data-a="close">إلغاء</button><button class="save" data-a="saveMine">احفظ الأسئلة</button></div>
    </div>`;
    sheet.hidden = false;
    const ta = $('#mineTa');
    ta.value = mineText();
    const upd = () => {
      const r = parseMine(ta.value);
      $('#mineSt').innerHTML = `<b>${r.qs.length ? AC.qs(r.qs.length) : 'ولا سؤال'}</b> جاهزة` + (r.bad.length ? ` · <span class="bad">سطر ${r.bad.slice(0, 5).join('، ')} ناقص الخيارات</span>` : '');
    };
    ta.addEventListener('input', upd); upd();
    setTimeout(() => ta.focus(), 50);
  }
  function closeSheet() { sheet.hidden = true; sheet.innerHTML = ''; }

  let toastT = null;
  function toast(t) {
    const el = $('#toast');
    el.textContent = t; el.hidden = false;
    el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
    clearTimeout(toastT); toastT = setTimeout(() => { el.hidden = true; }, 2600);
  }

  /* ═════════════ التحكم: الفأرة والكيبورد ═════════════ */
  stage.addEventListener('click', e => {
    SFX.init();
    const el = e.target.closest('[data-a],[data-pack],[data-count],[data-limit]');
    if (!el) return;
    if (el.dataset.pack && !e.target.closest('[data-a]')) { S.pack = el.dataset.pack; if (S.pack === 'mine' && !mineQs().length) openEditor(); commit(); return; }
    if (el.dataset.count) { S.count = +el.dataset.count; commit(); return; }
    if (el.dataset.limit) { S.limit = +el.dataset.limit; commit(); return; }
    const a = el.dataset.a;
    switch (a) {
      case 'start': start(); break;
      case 'next': next(); break;
      case 'pause': togglePause(); break;
      case 'end': if (confirm('تنهي التحدي الحين وتعرض النتيجة؟')) toFinal(); break;
      case 'again': toLobby(true); break;
      case 'lobby': toLobby(true); break;
      case 'host': openHost(); break;
      case 'mine': S.pack = 'mine'; commit(); openEditor(); break;
      case 'saveMine': {
        const text = $('#mineTa').value;
        LS.set('ahc_mine_text', text);
        const n = parseMine(text).qs.length;
        if (n) S.pack = 'mine';
        closeSheet(); commit();
        toast(n ? 'انحفظت ' + AC.qs(n) : 'ما فيه أسئلة محفوظة');
        break;
      }
      case 'close': closeSheet(); break;
      case 'snd': SFX.setMuted(!SFX.muted); renderCtrl(); break;
      case 'full': fullscreen(); break;
    }
  });
  function fullscreen() {
    try { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen(); } catch (e) { }
  }
  document.addEventListener('keydown', e => {
    if (e.target.closest && e.target.closest('textarea,input')) return;
    if (!sheet.hidden) { if (e.key === 'Escape') closeSheet(); return; }
    SFX.init();
    if (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowLeft') { e.preventDefault(); next(); }
    else if (e.key === 'p' || e.key === 'P' || e.key === 'ج') togglePause();
    else if (e.key === 'f' || e.key === 'F' || e.key === 'ب') fullscreen();
  });

  /* المؤشر والأزرار تختفي لو ما تحركت الفأرة */
  let idleT = null;
  const wakeUi = () => { document.body.classList.remove('idle'); clearTimeout(idleT); idleT = setTimeout(() => { if (S.phase !== 'lobby') document.body.classList.add('idle'); }, 3500); };
  addEventListener('mousemove', wakeUi); addEventListener('mousedown', wakeUi);

  /* ═════════════ المسرح 1920×1080 على أي شاشة ═════════════ */
  function fit() {
    const s = Math.min(innerWidth / 1920, innerHeight / 1080);
    stage.style.transform = `translate(${(innerWidth - 1920 * s) / 2}px,${(innerHeight - 1080 * s) / 2}px) scale(${s})`;
  }
  addEventListener('resize', fit); fit();

  /* خطوط الهوية في الخلفية، تتحرك بهدوء (نفس شاشة المكتب) */
  (() => {
    const cv = $('#bg'), g = cv.getContext && cv.getContext('2d');
    if (!g) return;
    const W = 1920, H = 1080;
    let k = 0, last = -1e9;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const RIBBONS = [
      { n: 18, y: 760, a1: 110, a2: 50, spread: 200, alpha: 1 },
      { n: 10, y: 230, a1: 80, a2: 34, spread: 120, alpha: .5 },
    ];
    function size() {
      const s = Math.min(innerWidth / W, innerHeight / H) * (devicePixelRatio || 1);
      const nk = Math.max(.6, Math.min(1.5, s));
      if (Math.abs(nk - k) > .01) { k = nk; cv.width = Math.round(W * k); cv.height = Math.round(H * k); }
    }
    function paint(t) {
      g.setTransform(k, 0, 0, k, 0, 0);
      g.clearRect(0, 0, W, H);
      g.lineWidth = 1.6; g.lineJoin = 'round';
      RIBBONS.forEach((r, ri) => {
        const ph = ri * 2.1;
        for (let i = 0; i < r.n; i++) {
          const f = i / (r.n - 1);
          g.strokeStyle = `rgba(198,160,255,${((0.05 + 0.15 * f) * r.alpha).toFixed(3)})`;
          g.beginPath();
          for (let x = -60; x <= W + 60; x += 20) {
            const c = r.y + r.a1 * Math.sin(x * 0.0021 + t * 0.2 + ph) + r.a2 * Math.sin(x * 0.0057 - t * 0.27 + 1.3 + ph);
            const spread = r.spread * Math.sin(x * 0.0016 - t * 0.15 + 0.6 + ph) + 40;
            const y = c + (f - 0.5) * spread + 12 * Math.sin(x * 0.011 + t * 0.5 + f * 3);
            if (x === -60) g.moveTo(x, y); else g.lineTo(x, y);
          }
          g.stroke();
        }
      });
    }
    function frame(ts) {
      requestAnimationFrame(frame);
      if (document.hidden || ts - last < 33) return;
      last = ts; paint(ts / 1000);
    }
    size(); addEventListener('resize', () => { size(); if (still) paint(0); });
    if (still) paint(0); else requestAnimationFrame(frame);
  })();

  /* ═════════════ يلا ═════════════ */
  boot();
  window.__ahc = { get S() { return S; }, get room() { return room; }, get token() { return token; }, online, act, next };
  document.fonts && document.fonts.ready.then(() => renderSoon(true));
  render();
  if (typeof Peer === 'undefined') setNet('bad');
  else startPeer();
})();
