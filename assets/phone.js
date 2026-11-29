'use strict';
/* صفحة الجوال: لاعب، أو جوال المقدم لو الرابط فيه h= */
(function () {
  const $ = (s, el = document) => el.querySelector(s);
  const esc = AC.esc, LS = AC.LS, B = AC.bidi, N = AC.num;
  const qs = new URLSearchParams(location.search);
  let room = (qs.get('r') || '').replace(/\D/g, '').slice(0, 6);
  const HT = qs.get('h') || '';
  const IS_HOST = !!HT;

  let pid = LS.get('ahc_pid', '');
  if (!pid) { pid = AC.uid(12); LS.set('ahc_pid', pid); }
  const saved = LS.get('ahc_me', { name: '', dep: '' });

  let peer = null, conn = null, V = null, status = 'idle', lastMsg = 0, openTimer = null;
  const ui = { editing: false, name: saved.name || '', dep: saved.dep || '', other: '', picked: null, mineOpen: false };
  if (ui.dep && !AC.DEPS.includes(ui.dep)) { ui.other = ui.dep; ui.dep = 'أخرى'; }
  const app = $('#app');
  const DEP_COLORS = ['#C6A0FF', '#3DD9C1', '#FFB547', '#FF8FA8', '#7FB2FF', '#F5E06B', '#B6F09C'];
  const depColor = d => { const i = AC.DEPS.indexOf(d); return i >= 0 ? DEP_COLORS[i] : '#FFFFFF'; };

  const ICON = {
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    cross: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
  };

  /* ═════════════ الاتصال ═════════════ */
  function connect() {
    if (!room) { render(); return; }
    if (typeof Peer === 'undefined') { status = 'nolib'; render(); return; }
    status = V ? 'reconnecting' : 'connecting';
    render();
    if (!peer || peer.destroyed) {
      const p = new Peer({ debug: 1 });
      peer = p;
      p.on('open', () => { if (peer === p) openConn(); });
      p.on('disconnected', () => { if (peer === p && !p.destroyed) setTimeout(() => { try { p.reconnect(); } catch (e) { } }, 1200); });
      p.on('error', e => {
        if (peer !== p) return;
        const t = e && e.type;
        if (t === 'peer-unavailable') { status = 'noscreen'; render(); retrySoon(2500); return; }
        if (t === 'browser-incompatible') { status = 'nolib'; render(); return; }
        status = V ? 'reconnecting' : 'connecting';
        render();
        setTimeout(() => {
          if (peer !== p) return;
          if (p.destroyed) { peer = null; connect(); }
          else if (p.disconnected) { try { p.reconnect(); } catch (_) { } }
          else openConn();
        }, 2500);
      });
    } else if (peer.open) openConn();
    else if (peer.disconnected) { try { peer.reconnect(); } catch (e) { } }
  }
  let retryT = null;
  function retrySoon(ms) {
    clearTimeout(retryT);
    retryT = setTimeout(() => { if (status !== 'ok') { if (peer && peer.open) openConn(); else connect(); } }, ms);
  }
  function openConn() {
    if (conn) { const old = conn; conn = null; try { old.close(); } catch (e) { } }
    const c = peer.connect(AC.PREFIX + room, { serialization: 'json', reliable: true });
    conn = c;
    clearTimeout(openTimer);
    openTimer = setTimeout(() => { if (conn === c && !c.open) retrySoon(100); }, 9000);
    c.on('open', () => {
      if (conn !== c) return;
      clearTimeout(openTimer);
      status = 'ok'; lastMsg = Date.now();
      send(IS_HOST ? { t: 'hello', role: 'host', token: HT } : { t: 'hello', role: 'player', pid });
      render();
    });
    c.on('data', d => { if (conn === c) { lastMsg = Date.now(); onMsg(d); } });
    c.on('close', () => { if (conn !== c) return; conn = null; status = 'reconnecting'; render(); retrySoon(1200); });
    c.on('error', () => { });
  }
  function send(m) { try { if (conn && conn.open) { conn.send(m); return true; } } catch (e) { } return false; }
  function act(a, extra = {}) { if (!send(Object.assign({ t: 'act', a }, extra))) toast('الاتصال مقطوع… ثواني ويرجع'); }

  setInterval(() => {
    if (status === 'ok') {
      send({ t: 'ping' });
      if (Date.now() - lastMsg > 12000) { status = 'reconnecting'; render(); retrySoon(100); }
    }
  }, 4000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (status !== 'ok' || Date.now() - lastMsg > 8000) retrySoon(100);
      wake();
    }
  });

  /* مواعيد السؤال على ساعة الجوال */
  const T = { key: null, readAt: 0, endAt: 0, limit: 20 };
  function onMsg(d) {
    if (!d || typeof d !== 'object') return;
    if (d.t === 'denied') { status = 'denied'; render(); return; }
    if (d.t === 'full') { toast('التحدي مليان'); return; }
    if (d.t !== 'view') return;
    const prev = V; V = d.v;
    if (V.q) { const now = Date.now(); T.key = V.q.key; T.readAt = now + V.q.readMs; T.endAt = now + V.q.leftMs; T.limit = V.q.limit; }
    feel(prev, V);
    render();
  }

  function feel(a, b) {
    try {
      if (IS_HOST || !b) return;
      const newQ = b.phase === 'q' && (!a || a.phase !== 'q' || a.qi !== b.qi);
      if (newQ && navigator.vibrate) navigator.vibrate(50);
      if (b.phase === 'reveal' && (!a || a.phase !== 'reveal') && b.me && b.me.last) {
        if (navigator.vibrate) navigator.vibrate(b.me.last.ok ? [80, 50, 80] : 220);
        SFX.play(b.me.last.ok ? 'good' : 'bad');
      }
      if (b.phase === 'final' && a && a.phase !== 'final') SFX.play('win');
    } catch (e) { }
  }

  let wl = null;
  async function wake() { try { if ('wakeLock' in navigator && (!wl || wl.released)) wl = await navigator.wakeLock.request('screen'); } catch (e) { } }

  /* ═════════════ الرسم ═════════════ */
  let lastHtml = '', lastScene = '';
  function render() {
    const { html, scene } = build();
    if (html === lastHtml) return;
    const active = document.activeElement;
    const keepFocus = active && active.id && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA') ? { id: active.id, s: active.selectionStart, e: active.selectionEnd } : null;
    lastHtml = html;
    app.innerHTML = html;
    if (scene !== lastScene) { const m = $('.main', app); if (m) m.classList.add('in'); lastScene = scene; }
    if (keepFocus) { const el = document.getElementById(keepFocus.id); if (el) { el.focus(); try { el.setSelectionRange(keepFocus.s, keepFocus.e); } catch (e) { } } }
    tick();
  }
  function bar(extra = '') {
    return `<div class="bar"><img src="assets/logo-white.svg" alt="أهداف"><span class="sep"></span><span class="t">تحدي أهداف</span><span class="end">${extra}</span></div>`;
  }
  function wrap(scene, inner, extra) { return { scene, html: bar(extra) + `<div class="main">${inner}</div>` }; }

  function build() {
    if (!room) return wrap('room', roomForm());
    const roomPill = `<span class="pill">${room}</span>`;
    if (status === 'nolib') return wrap('err', `<div class="card"><b class="h">المتصفح ما يدعم اللعبة</b><p>جرّب تفتح الرابط في Safari أو Chrome.</p></div>`);
    if (status === 'denied') return wrap('err', `<div class="card"><b class="h">رابط المقدم انتهى</b><p>امسح باركود «جوال المقدم» من الشاشة مرة ثانية.</p></div>`);
    if (!V) {
      const msg = status === 'noscreen'
        ? `<div class="card"><b class="h">ما لقينا الشاشة</b><p>تأكد إن شاشة التحدي مفتوحة وإن الرمز <b>${room}</b> هو نفسه اللي على الشاشة.</p></div>${roomForm(true)}`
        : `<div class="card"><b class="h">ندخلك التحدي…</b><div class="waitdots"><i></i><i></i><i></i></div></div>`;
      return wrap('wait', msg, roomPill);
    }
    const banner = status === 'ok' ? '' : `<div class="banner">انقطع الاتصال… نرجعك الحين</div>`;
    if (IS_HOST) return wrap('host-' + V.phase, banner + hostHTML(), `<span class="pill w">المقدم</span>` + roomPill);
    const scorePill = V.me && V.phase !== 'lobby' ? `<span class="pill w">${N(V.me.score)}</span>` : roomPill;
    if (!V.me || ui.editing) return wrap('join', banner + joinForm(), roomPill);
    return wrap(V.phase + ':' + V.qi + ':' + V.game, banner + playerHTML(), scorePill);
  }

  function roomForm(again) {
    return `${again ? '' : '<h1>تحدي أهداف</h1><p class="lead">اكتب رمز الغرفة اللي على الشاشة.</p>'}
      <input class="field code" id="roomIn" inputmode="numeric" maxlength="6" placeholder="0000" value="${again ? '' : esc(room)}" autocomplete="off">
      <button class="big" data-a="room">${again ? 'جرّب رمز ثاني' : 'ادخل'}</button>`;
  }

  function joinForm() {
    const deps = AC.DEPS.concat('أخرى').map(d => `<button data-dep="${esc(d)}" class="${ui.dep === d ? 'on' : ''}" style="--c:${depColor(d)}"><i></i>${esc(d)}</button>`).join('');
    return `<h1>هلا والله</h1><p class="lead">اكتب اسمك واختر قسمك، والأسئلة تطلع على الشاشة.</p>
      <p class="lbl">اسمك</p>
      <input class="field" id="nameIn" maxlength="18" placeholder="مثلًا: عبدالرحمن" value="${esc(ui.name)}" autocomplete="off" enterkeyhint="done">
      <p class="lbl">قسمك</p>
      <div class="deps">${deps}</div>
      ${ui.dep === 'أخرى' ? `<input class="field" id="otherIn" maxlength="24" placeholder="اكتب اسم قسمك" value="${esc(ui.other)}" autocomplete="off">` : ''}
      <button class="big" data-a="join" ${canJoin() ? '' : 'disabled'}>${V && V.me ? 'احفظ' : 'ادخل التحدي'}</button>
      ${V && V.me && ui.editing ? '<button class="link" data-a="cancelEdit">رجوع</button>' : ''}`;
  }
  function canJoin() { return ui.name.trim().length > 0 && !!ui.dep && (ui.dep !== 'أخرى' || ui.other.trim().length > 0); }
  const myDep = () => ui.dep === 'أخرى' ? ui.other.trim() : ui.dep;

  function meLine() {
    return `<div class="me" style="--c:${depColor(V.me.dep)}"><i></i><span>${esc(V.me.name)} · ${esc(V.me.dep)}</span></div>`;
  }
  function optKey(i, tf) { return tf ? (i === 0 ? ICON.check : ICON.cross) : AC.OPT[i].k; }
  function rankLine(me) { return `<div class="stats"><div class="stat"><span>ترتيبك</span><b>${me.rank || '—'}<small>من ${V.nPlayers}</small></b></div><div class="stat"><span>نقاطك</span><b>${N(me.score)}</b></div></div>`; }
  function depLine() {
    return V.dep ? `<div class="stats"><div class="stat"><span>قسمك ${esc(V.me.dep)}</span><b>${V.dep.rank}<small>من ${V.dep.of} أقسام</small></b></div><div class="stat"><span>متوسط قسمك</span><b>${N(V.dep.avg)}</b></div></div>` : '';
  }

  function playerHTML() {
    const me = V.me;
    switch (V.phase) {
      case 'lobby':
        return `<div class="card pur"><img class="mark" src="assets/mark-white.svg" alt=""><span class="k">أنت داخل</span><b class="h">ننتظر يبدأ التحدي</b><p>عيونك على الشاشة، والجواب من هنا. كل ما جاوبت أسرع، أخذت نقاط أكثر.</p>${meLine()}<div class="waitdots"><i></i><i></i><i></i></div></div>
          <div class="card"><span class="k">الحين في التحدي</span><b class="h">${AC.players(V.nPlayers)}</b></div>
          <button class="link" data-a="edit">غيّر اسمي أو قسمي</button>`;
      case 'q': {
        const q = V.q;
        const top = `<div class="qtop"><span>السؤال <b>${V.qi + 1}</b> من ${V.total}</span><span id="tleft"></span></div><div class="tbar" id="tbar"><i></i></div>`;
        const picked = V.mine != null ? V.mine : (ui.picked && ui.picked.key === q.key ? ui.picked.c : null);
        if (picked != null) {
          const c = AC.OPT[picked];
          return `${top}<p class="qt">${B(q.text)}</p><div class="locked" style="--c:${c.c};--ink2:${c.ink}"><span class="kk">${optKey(picked, q.tf)}</span><b>${B(q.opts[picked])}</b><span>انحفظ جوابك. ننتظر الباقين…</span></div>`;
        }
        if (Date.now() < T.readAt) return `${top}<p class="qt">${B(q.text)}</p><div class="ready" id="ready">استعد…</div>`;
        const mx = Math.max(...q.opts.map(o => String(o).length)), fs = q.tf ? '' : `font-size:${mx <= 8 ? 30 : mx <= 16 ? 25 : mx <= 28 ? 21 : 18}px`;
        const opts = q.opts.map((o, i) => { const c = AC.OPT[i]; return `<button class="op" data-pick="${i}" style="--c:${c.c};--ink2:${c.ink}"><span class="kk">${optKey(i, q.tf)}</span><span class="tx" style="${fs}">${B(o)}</span></button>`; }).join('');
        return `${top}<p class="qt">${B(q.text)}</p><div class="opts ${q.opts.length === 2 ? 'two' : ''}">${opts}</div>`;
      }
      case 'reveal': {
        const q = V.q, L = me.last || { ok: false, c: -1 };
        const right = q && q.ans != null ? q.opts[q.ans] : '';
        const res = L.ok
          ? `<div class="res ok"><span class="ic">${ICON.check}</span><b>صح!</b><span class="pts">+${N(L.pts)}</span></div>`
          : L.c >= 0
            ? `<div class="res no"><span class="ic">${ICON.cross}</span><b>خطأ</b><span class="ans">الجواب الصح: <strong>${B(right)}</strong></span></div>`
            : `<div class="res none"><span class="ic">${ICON.clock}</span><b>ما لحقت</b><span class="ans">الجواب الصح: <strong>${B(right)}</strong></span></div>`;
        const st = me.streak >= 2 ? `<div class="streak">${me.streak} أجوبة صح ورا بعض</div>` : '';
        return res + st + rankLine(me);
      }
      case 'board':
        return `<div class="card pur"><img class="mark" src="assets/mark-white.svg" alt=""><span class="k">بعد السؤال ${V.qi + 1} من ${V.total}</span><b class="h">${me.rank === 1 ? 'أنت الأول!' : 'ترتيبك ' + me.rank}</b><p>شوف الترتيب على الشاشة. السؤال الجاي قريب.</p></div>${rankLine(me)}${depLine()}`;
      case 'final': {
        const top = (V.top || []).map((p, i) => `<div class="${p.name === me.name && p.score === me.score ? 'me1' : ''}"><span class="r">${i + 1}</span><span class="n">${esc(p.name)}</span><span class="s">${N(p.score)}</span></div>`).join('');
        return `<div class="card w"><span class="k">انتهى التحدي</span><div class="place"><small>مركزك</small>${me.rank || '—'}</div><p style="text-align:center">${N(me.score)} نقطة · ${me.ok} صح من ${V.total}</p></div>
          ${V.topDep ? `<div class="card pur"><img class="mark" src="assets/mark-white.svg" alt=""><span class="k">القسم البطل</span><b class="h">${esc(V.topDep.name)}</b><p>متوسط ${N(V.topDep.avg)} نقطة</p></div>` : ''}
          <div class="top3">${top}</div>${depLine()}`;
      }
    }
    return '';
  }

  /* ───── جوال المقدم ───── */
  function hostHTML() {
    const ps = V.players || [];
    const plist = ps.length ? `<div class="plist">${ps.map(p => `<div><span class="on ${p.on ? '' : 'off'}"></span><span class="n">${esc(p.name)} <span class="d">${esc(p.dep)}</span></span>${V.phase === 'q' && p.ans ? '<span class="ok">جاوب</span>' : ''}${V.phase !== 'lobby' ? `<span class="s">${N(p.score)}</span>` : ''}<button class="x" data-kick="${esc(p.id)}" aria-label="شيل">×</button></div>`).join('')}</div>` : '<p class="small">ما دخل أحد للحين.</p>';
    if (V.phase === 'lobby') {
      const packs = V.packs.map(p => `<button data-hpack="${p.id}" class="${p.id === V.pack ? 'on' : ''}">${esc(p.name)} · ${p.n}</button>`).join('');
      return `<div class="card"><span class="k">الأسئلة</span><div class="hrow" style="margin-top:8px">${packs}</div>
          <p class="lbl" style="margin-top:14px">العدد</p><div class="hrow" style="margin-top:10px">${V.counts.map(n => `<button data-hcount="${n}" class="${n === V.count ? 'on' : ''}">${n}</button>`).join('')}</div>
          <p class="lbl" style="margin-top:14px">وقت السؤال</p><div class="hrow" style="margin-top:10px">${V.limits.map(n => `<button data-hlimit="${n}" class="${n === V.limit ? 'on' : ''}">${n} ثانية</button>`).join('')}</div>
        </div>
        <button class="big" data-a="hstart" ${ps.length ? '' : 'disabled'}>ابدأ التحدي</button>
        <div class="card"><span class="k">اللاعبين (${ps.length})</span><div style="margin-top:10px">${plist}</div></div>
        <div class="card"><span class="k">أسئلتي</span>
          ${ui.mineOpen ? `<p class="small" style="margin:6px 0 8px">كل سطر: السؤال | الجواب الصح | خيار غلط | خيار غلط</p><textarea class="field" id="mineIn" placeholder="اكتب أسئلتك هنا">${esc(ui.mineDraft != null ? ui.mineDraft : V.mineText)}</textarea><div class="hgrid" style="margin-top:10px"><button class="big pur" data-a="saveMine">احفظ</button><button class="big ghost" data-a="closeMine">إلغاء</button></div>`
          : `<p>${V.packs.find(p => p.id === 'mine').n ? AC.qs(V.packs.find(p => p.id === 'mine').n) + ' محفوظة على الشاشة' : 'اكتب أسئلة خاصة بالفريق'}</p><button class="big ghost" style="margin-top:10px" data-a="openMine">اكتب أو عدّل</button>`}
        </div>`;
    }
    if (V.phase === 'final') {
      return `<div class="card w"><span class="k">انتهى التحدي</span><b class="h">النتيجة على الشاشة</b></div>
        <button class="big" data-a="hagain">تحدي جديد بنفس اللاعبين</button>
        <div class="card"><span class="k">الترتيب</span><div style="margin-top:10px">${plist}</div></div>`;
    }
    const q = V.q;
    const stage = V.phase === 'q' ? 'السؤال مفتوح' : V.phase === 'reveal' ? 'الجواب على الشاشة' : 'الترتيب على الشاشة';
    return `<div class="card hq"><span class="k">السؤال ${V.qi + 1} من ${V.total} · ${stage}</span>
        ${q ? `<p style="font-weight:700;color:#fff">${B(q.text)}</p><div class="ans">الجواب: ${B(q.opts[q.ans])}</div><p class="small" style="margin-top:6px">جاوب ${q.nAns} من ${V.nPlayers}</p>` : ''}
      </div>
      <button class="big" data-a="hnext">${V.phase === 'q' ? 'اكشف الجواب' : V.phase === 'reveal' && V.qi >= V.total - 1 ? 'النتيجة النهائية' : V.phase === 'reveal' ? 'الترتيب' : 'السؤال الجاي'}</button>
      <div class="hgrid"><button class="big ghost" data-a="hpause">${V.paused ? 'كمّل' : 'إيقاف مؤقت'}</button><button class="big warn" data-a="hend">إنهاء التحدي</button></div>
      <div class="card"><span class="k">اللاعبين</span><div style="margin-top:10px">${plist}</div></div>`;
  }

  /* شريط الوقت يتحرك بدون ما نعيد رسم الصفحة */
  function tick() {
    if (!V || V.phase !== 'q') return;
    const now = Date.now();
    const b = $('#tbar i'), tl = $('#tleft');
    const reading = now < T.readAt;
    if (!reading && $('#ready')) { render(); return; }
    const left = reading ? T.limit * 1000 : Math.max(0, T.endAt - now);
    if (b) b.style.transform = `scaleX(${(left / (T.limit * 1000)).toFixed(3)})`;
    const sec = Math.ceil(left / 1000);
    if (tl) tl.textContent = reading ? '' : sec + ' ثانية';
    const tb = $('#tbar'); if (tb) tb.classList.toggle('low', !reading && sec <= 5);
  }
  setInterval(tick, 150);

  let toastT = null;
  function toast(t) { const el = $('#toast'); el.textContent = t; el.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { el.hidden = true; }, 2200); }

  /* ═════════════ اللمس ═════════════ */
  app.addEventListener('input', e => {
    if (e.target.id === 'nameIn') { ui.name = e.target.value; const b = $('[data-a=join]'); if (b) b.disabled = !canJoin(); }
    if (e.target.id === 'otherIn') { ui.other = e.target.value; const b = $('[data-a=join]'); if (b) b.disabled = !canJoin(); }
    if (e.target.id === 'mineIn') ui.mineDraft = e.target.value;
    if (e.target.id === 'roomIn') e.target.value = e.target.value.replace(/\D/g, '');
  });
  app.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    if (e.target.id === 'roomIn') { e.preventDefault(); handle('room'); }
    if (e.target.id === 'nameIn' || e.target.id === 'otherIn') { e.preventDefault(); e.target.blur(); if (canJoin()) handle('join'); }
  });
  app.addEventListener('click', e => {
    SFX.init(); wake();
    const t = e.target.closest('[data-a],[data-dep],[data-pick],[data-kick],[data-hpack],[data-hcount],[data-hlimit]');
    if (!t) return;
    const d = t.dataset;
    if (d.dep) { ui.dep = d.dep; lastHtml = ''; render(); if (ui.dep === 'أخرى') { const o = $('#otherIn'); if (o) o.focus(); } return; }
    if (d.pick != null) return pick(+d.pick);
    if (d.kick) { if (confirm('تشيل هذا اللاعب من التحدي؟')) act('kick', { pid: d.kick }); return; }
    if (d.hpack) return act('set', { pack: d.hpack });
    if (d.hcount) return act('set', { count: +d.hcount });
    if (d.hlimit) return act('set', { limit: +d.hlimit });
    handle(d.a);
  });
  function handle(a) {
    switch (a) {
      case 'room': {
        const v = ($('#roomIn') || {}).value || '';
        const r = v.replace(/\D/g, '').slice(0, 6);
        if (r.length < 4) { toast('الرمز أربعة أرقام'); return; }
        room = r; V = null;
        history.replaceState(null, '', location.pathname + '?r=' + r + (HT ? '&h=' + encodeURIComponent(HT) : ''));
        if (conn) { try { conn.close(); } catch (e) { } conn = null; }
        connect(); return;
      }
      case 'join': {
        if (!canJoin()) return;
        const name = ui.name.replace(/\s+/g, ' ').trim().slice(0, 18), dep = myDep();
        LS.set('ahc_me', { name, dep });
        send({ t: 'join', name, dep });
        ui.editing = false; lastHtml = ''; render(); return;
      }
      case 'edit': ui.editing = true; ui.name = V.me.name; if (AC.DEPS.includes(V.me.dep)) ui.dep = V.me.dep; else { ui.dep = 'أخرى'; ui.other = V.me.dep; } lastHtml = ''; render(); return;
      case 'cancelEdit': ui.editing = false; lastHtml = ''; render(); return;
      case 'hstart': act('start'); return;
      case 'hnext': act('next'); return;
      case 'hpause': act('pause'); return;
      case 'hend': if (confirm('تنهي التحدي الحين وتعرض النتيجة؟')) act('end'); return;
      case 'hagain': act('again'); return;
      case 'openMine': ui.mineOpen = true; ui.mineDraft = null; lastHtml = ''; render(); return;
      case 'closeMine': ui.mineOpen = false; ui.mineDraft = null; lastHtml = ''; render(); return;
      case 'saveMine': {
        const text = ($('#mineIn') || {}).value || '';
        const r = parseMine(text);
        act('mine', { text });
        ui.mineOpen = false; ui.mineDraft = null; lastHtml = ''; render();
        toast(r.qs.length ? 'انحفظت ' + AC.qs(r.qs.length) : 'ما فيه أسئلة صحيحة');
        return;
      }
    }
  }
  function pick(i) {
    if (!V || V.phase !== 'q' || !V.q || Date.now() < T.readAt) return;
    if (V.mine != null || (ui.picked && ui.picked.key === V.q.key)) return;
    ui.picked = { key: V.q.key, c: i };
    try { if (navigator.vibrate) navigator.vibrate(30); } catch (e) { }
    SFX.play('answer');
    send({ t: 'answer', c: i, qi: V.qi, g: V.game });
    render();
  }

  /* لو كان داخل من قبل ونفس الجهاز: نرسل اسمه تلقائيًا أول ما نتصل */
  let autoJoined = false;
  function autoJoin() {
    if (autoJoined || IS_HOST || !V || V.me || !saved.name || !saved.dep) return;
    autoJoined = true;
    send({ t: 'join', name: saved.name, dep: saved.dep });
  }
  setInterval(autoJoin, 600);

  window.__ahp = { get V() { return V; }, get status() { return status; }, pick, handle, ui };
  render();
  connect();
})();
