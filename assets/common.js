'use strict';
/* أدوات مشتركة بين الشاشة والجوالات — تحدي أهداف */

const AC = {
  PREFIX: 'ahdafch-v1-',
  PUBLIC: 'https://abdulrahmanalhussinan.github.io/ahdaf-challenge/',

  /* الأقسام نفسها اللي في لوحة مهام شاشة المكتب */
  DEPS: ['إدارة المشاريع', 'تطوير الأعمال', 'المؤثرين', 'الديجتال', 'الإنتاج', 'العلاقات العامة'],

  /* ألوان الخيارات الأربعة (نفس الألوان على الشاشة والجوال) */
  OPT: [
    { k: 'أ', c: '#C6A0FF', ink: '#1A033F' },
    { k: 'ب', c: '#3DD9C1', ink: '#04261F' },
    { k: 'ج', c: '#FFB547', ink: '#2A1600' },
    { k: 'د', c: '#FF8FA8', ink: '#3A0716' },
  ],

  esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  },

  uid(n = 8) {
    const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
    const r = crypto.getRandomValues(new Uint8Array(n));
    let s = '';
    for (const x of r) s += abc[x % abc.length];
    return s;
  },

  LS: {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* وضع خاص أو تخزين ممتلئ */ } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { } },
  },

  qrSvg(text, fg = '#1A033F', bg = '#ffffff') {
    const q = qrcode(0, 'M');
    q.addData(text);
    q.make();
    const n = q.getModuleCount(), m = 2, size = n + m * 2;
    let d = '';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + m},${y + m}h1v1h-1z`;
    return `<svg viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="${bg}"/><path d="${d}" fill="${fg}"/></svg>`;
  },

  /* العدد مع المعدود بالعربي */
  players(n) {
    if (n === 0) return 'ولا أحد';
    if (n === 1) return 'لاعب واحد';
    if (n === 2) return 'لاعبين';
    if (n <= 10) return n + ' لاعبين';
    return n + ' لاعب';
  },
  qs(n) {
    if (n === 1) return 'سؤال واحد';
    if (n === 2) return 'سؤالين';
    if (n <= 10) return n + ' أسئلة';
    return n + ' سؤال';
  },

  /* 12,340 */
  num(n) { return Number(n || 0).toLocaleString('en-US'); },

  /* نص الجواب: "+748" أو "@ahdaf" تنعرض صح داخل الصفحة العربية */
  bidi(s) { return `<bdi dir="auto">${AC.esc(s)}</bdi>`; },
};

/* أصوات ناعمة مولّدة (بدون ملفات) — دافية وبدون حدّة */
const SFX = (() => {
  let ctx = null, master = null, muted = AC.LS.get('ahc_mute', false);
  function init() {
    try {
      if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
      const A = window.AudioContext || window.webkitAudioContext;
      if (!A) return;
      ctx = new A();
      master = ctx.createGain();
      master.gain.value = 0.6;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 3600; lp.Q.value = 0.5;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -18; comp.ratio.value = 3;
      master.connect(lp); lp.connect(comp); comp.connect(ctx.destination);
    } catch (e) { ctx = null; }
  }
  function tone(f, t0, dur, o = {}) {
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(f, t0);
    if (o.f2) osc.frequency.exponentialRampToValueAtTime(o.f2, t0 + dur);
    const vol = o.vol || 0.25, att = o.att || 0.012;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + att);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g); g.connect(master);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
  }
  const P = {
    join(t) { tone(784, t, 0.18, { vol: 0.12 }); tone(1047, t + 0.07, 0.3, { vol: 0.1 }); },
    question(t) { tone(440, t, 0.25, { type: 'triangle', vol: 0.16 }); tone(660, t + 0.1, 0.45, { type: 'triangle', vol: 0.16 }); },
    tock(t) { tone(620, t, 0.12, { vol: 0.14, f2: 430 }); },
    answer(t) { tone(523, t, 0.16, { type: 'triangle', vol: 0.1 }); },
    reveal(t) { tone(659, t, 0.45, { type: 'triangle', vol: 0.24 }); tone(988, t + 0.09, 0.9, { vol: 0.18 }); tone(1319, t + 0.09, 0.5, { vol: 0.05 }); },
    good(t) { [523, 659, 784].forEach((f, i) => tone(f, t + i * 0.07, 0.4, { type: 'triangle', vol: 0.18 })); },
    bad(t) { tone(220, t, 0.35, { type: 'triangle', vol: 0.22, f2: 170 }); tone(110, t, 0.35, { vol: 0.16 }); },
    board(t) { tone(392, t, 0.25, { type: 'triangle', vol: 0.18 }); tone(523, t + 0.13, 0.25, { type: 'triangle', vol: 0.18 }); tone(659, t + 0.26, 0.7, { type: 'triangle', vol: 0.2 }); tone(988, t + 0.26, 0.9, { vol: 0.07 }); },
    start(t) { [294, 392, 494, 587].forEach((f, i) => tone(f, t + i * 0.12, 0.7, { type: 'triangle', vol: 0.16 })); },
    win(t) {
      const ch = [[523, 659, 784], [587, 740, 880], [659, 831, 988], [784, 988, 1175]];
      ch.forEach((c, i) => c.forEach(f => tone(f, t + i * 0.22, i === 3 ? 1.6 : 0.4, { type: 'triangle', vol: 0.12 })));
      tone(262, t + 0.66, 1.6, { vol: 0.16 });
    },
  };
  return {
    init,
    get muted() { return muted; },
    setMuted(m) { muted = !!m; AC.LS.set('ahc_mute', muted); },
    play(name) {
      try {
        if (muted) return;
        if (!ctx) init();
        if (!ctx || !P[name]) return;
        if (ctx.state === 'suspended') ctx.resume();
        P[name](ctx.currentTime + 0.01);
      } catch (e) { }
    },
  };
})();
