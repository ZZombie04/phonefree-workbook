(() => {
  'use strict';
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const WB = window.WB, Ink = window.Ink, Curl = window.Curl, N = WB.n, RT = WB.ratio, U = 1000;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const pad = n => String(n).padStart(2, '0'), src = (n, d = '') => `pages/${d}p${pad(n)}.webp?v=${WB.v}`;
  const calm = matchMedia('(prefers-reduced-motion:reduce)'), coarse = matchMedia('(pointer:coarse)');
  const stage = $('#stage'), book = $('#book'), glc = $('#gl'), cur = $('#cur');

  // ───────── 상태 ─────────
  let W = 0, H = 0, w = 0, h = 0, single = false, page = 1;       // 화면 · 쪽 크기 · 펼친 쪽
  let z = 1, zl = 1, ox = 0, oy = 0, X = 0, Y = 0, base = 0;       // 확대 · 이동 · 책등 위치
  let turn = null, act = null, raf = 0, tool = 'hand', penSeen = false, stored = true, warned = false, moved = false;
  const dpr = () => Math.min(devicePixelRatio || 1, 3);
  const spread = p => single ? p : p >> 1;
  const last = () => single ? N : N >> 1;
  const sides = s => single ? [0, s] : [s ? s * 2 : 0, s * 2 + 1 <= N ? s * 2 + 1 : 0];
  const baseOf = s => single ? -.5 : s === 0 ? -.5 : s === last() ? .5 : 0;
  const label = p => { const [l, r] = sides(spread(p)); return l && r ? `${l}-${r}` : String(l || r); };

  // ───────── 쪽 그림 ─────────
  const imgs = new Map();
  const img = n => {
    let i = imgs.get(n);
    if (i) return i;
    i = new Image(); i.alt = ''; i.draggable = false; i.src = src(n);
    i.ready = i.decode().then(() => { i.ok = true; }).catch(() => new Promise(ok => {   // 끊긴 연결이면 한 번 더
      setTimeout(() => { i.src = src(n) + '&r=1'; i.decode().then(() => { i.ok = true; ok(); }, () => { imgs.delete(n); ok(); }); }, 900);
    }));
    imgs.set(n, i); return i;
  };
  const need = list => Promise.all(list.filter(n => n > 0 && n <= N).map(n => img(n).ready));

  // ───────── 펼친 면 ─────────
  const setSize = (c, a, b) => { if (c.width !== a || c.height !== b) { c.width = a; c.height = b; } else c.getContext('2d').clearRect(0, 0, a, b); };
  class Leaf {
    constructor(el) { this.el = el; this.n = 0; for (const k of ['pic', 'hl', 'ink', 'live', 'links']) this[k] = el.querySelector('.' + k); el.hidden = true; }
    show(n) {
      if (n === this.n) return;
      this.n = n; this.tmp = null; this.el.hidden = !n; this.pic.replaceChildren(); this.links.replaceChildren();
      if (!n) return;
      this.pic.append(img(n));
      this.el.setAttribute('role', 'img'); this.el.setAttribute('aria-label', `${n}쪽 ${WB.titles[n - 1]}`);
      for (const [x, y, a, b, to] of WB.links[n] || []) {
        const e = document.createElement('button');
        e.dataset.to = to; e.setAttribute('aria-label', `${to}쪽으로`);
        e.style.cssText = `left:${x / 10}%;top:${y / 10 / RT}%;width:${a / 10}%;height:${b / 10 / RT}%`;
        this.links.append(e);
      }
      this.paint(); this.sharp();
    }
    sharp() {                                                   // 크게 볼 때만 고해상도
      if (!this.n || w * z * dpr() < 1320 || this.pic.children.length > 1) return;
      const n = this.n, i = new Image(); i.alt = ''; i.draggable = false; i.src = src(n, 'hi/');
      i.decode().then(() => { if (this.n === n && this.pic.children.length < 2) this.pic.append(i); }, () => {});
    }
    px() { const cap = Math.sqrt((coarse.matches ? 4.2e6 : 9e6) / RT), a = Math.round(Math.min(w * zl * dpr(), cap)); return [a, Math.round(a * RT)]; }
    paint() {
      if (!this.n) return;
      const list = this.tmp || Ink.get(this.n), [a, b] = this.px(), k = a / U;
      for (const [cv, on] of [[this.hl, list.some(s => s.t === 'hl')], [this.ink, list.some(s => s.t !== 'hl')]]) {
        on ? setSize(cv, a, b) : cv.width > 1 && setSize(cv, 1, 1);
        if (on) Ink.paint(cv.getContext('2d'), list, k, cv === this.hl ? 'hl' : 'ink');
      }
    }
    draft(s) {
      const c = this.live;
      if (!s) { if (c.width > 1) setSize(c, 1, 1); return; }
      const [a, b] = this.px(); setSize(c, a, b); c.classList.toggle('mul', s.t === 'hl');
      Ink.stroke(c.getContext('2d'), s, a / U);
    }
  }
  const LL = new Leaf($('.leaf.l')), LR = new Leaf($('.leaf.r')), shade = $$('.shade'), edge = $$('.edge');

  const place = () => {
    X = W / 2 + base * w * z + ox; Y = H / 2 + oy;
    book.style.transform = `translate(${X}px,${Y}px) scale(${z / zl})`;
  };
  const bound = () => {
    const [l, r] = turn ? [1, 1] : sides(spread(page)), a = l ? w * z : 0, b = r ? w * z : 0, x0 = W / 2 + base * w * z;
    const L = x0 - a, R = x0 + b, m = 26;
    ox = R - L <= W ? 0 : clamp(ox, W - m - R, m - L);
    const hh = h * z / 2; oy = hh * 2 <= H ? 0 : clamp(oy, H / 2 - hh - m, hh - H / 2 + m);
  };
  let settle = 0;
  const sized = () => {                                         // 확대가 멎으면 그 크기로 다시 그린다
    settle = 0; zl = z;
    book.style.setProperty('--w', w * zl + 'px'); book.style.setProperty('--h', h * zl + 'px');
    place(); thick(spread(page));
    if (edit) edit.fit();
    for (const L of [LL, LR]) { L.paint(); L.sharp(); }
  };
  const view = () => {
    bound(); place();
    $('#bFit').textContent = Math.round(z * 100) + '%';
    document.body.classList.toggle('zoomed', z > 1.02);
    if (zl !== z) { clearTimeout(settle); settle = setTimeout(sized, 130); }
  };
  const thick = s => {                                          // 남은 쪽만큼 책 두께
    const t = single ? 0 : s / last(), m = Math.min(7, w * .012) * zl;
    edge[0].style.setProperty('--e', (single || s < 1 ? 0 : Math.max(1, t * m)) + 'px');
    edge[1].style.setProperty('--e', (single || s >= last() ? 0 : Math.max(1, (1 - t) * m)) + 'px');
  };
  const dim = (l, r) => {                                        // 책 그림자: 혼자 있는 쪽은 책등 쪽에도 드리운다
    shade[0].style.opacity = l; shade[1].style.opacity = r;
    shade[0].classList.toggle('solo', !r); shade[1].classList.toggle('solo', !l);
  };
  const measure = () => {
    const r = stage.getBoundingClientRect();
    if (!r.width || !r.height) return;
    W = r.width; H = r.height;
    const my = H < 480 ? 10 : 24, hd = Math.min(H - my * 2, (W - (W < 900 ? 28 : 132)) / 2 * RT), hs = Math.min(H - my * 2, (W - 24) * RT), was = single;
    single = hs > hd * 1.3; h = Math.max(120, Math.floor(single ? hs : hd)); w = h / RT;
    if (turn) end(false);
    base = baseOf(spread(page)); if (was !== single) { z = 1; ox = oy = 0; }
    zl = -1; bound(); lay(); sized(); view();
  };
  const lay = () => {                                           // 지금 펼친 쪽을 놓는다
    const s = spread(page), [l, r] = sides(s);
    LL.show(l); LR.show(r); base = baseOf(s);
    dim(l ? 1 : 0, r ? 1 : 0); thick(s);
    $('#iPage').value = label(page);
    for (const e of ['#bPrev', '#bPrev2']) $(e).disabled = s <= (single ? 1 : 0);
    for (const e of ['#bNext', '#bNext2']) $(e).disabled = s >= last();
    stage.setAttribute('aria-label', [l, r].filter(Boolean).map(n => `${n}쪽 ${WB.titles[n - 1]}`).join(', '));
    history.replaceState(null, '', page > 1 ? '#' + page : location.pathname + location.search);
    mark(); warm();
  };
  const idle = window.requestIdleCallback || (f => setTimeout(f, 60));
  const warm = () => {                                          // 앞뒤 쪽을 미리 준비
    const s = spread(page), g = [];
    for (const k of [s + 1, s - 1]) if (k >= (single ? 1 : 0) && k <= last()) g.push(...sides(k));
    need(g).then(() => {                                        // 한 번에 한 장씩 올려 화면이 멈칫하지 않게
      const q = [...sides(s), ...g].filter(Boolean), f = () => { if (turn || !curl.ok || spread(page) !== s) return; const n = q.shift(); if (n && img(n).ok) tex(n); if (q.length) idle(f); };
      idle(f);
    });
  };

  // ───────── 넘기기 ─────────
  const curl = new Curl(glc), comp = document.createElement('canvas');
  const compose = (n, a) => {
    const b = Math.round(a * RT); setSize(comp, a, b);
    const c = comp.getContext('2d'); c.globalCompositeOperation = 'source-over'; c.drawImage(img(n), 0, 0, a, b);
    const l = Ink.get(n);
    if (l.length) { c.globalCompositeOperation = 'multiply'; Ink.paint(c, l, a / U, 'hl'); c.globalCompositeOperation = 'source-over'; Ink.paint(c, l, a / U, 'ink'); }
    return comp;
  };
  const tsize = () => w * dpr() > 900 ? 1200 : 840;
  const tex = n => n ? curl.texture(`${n}:${Ink.ver(n)}:${tsize()}`, () => compose(n, tsize())) : null;
  const paper = n => curl.texture(`b${n}:${tsize()}`, () => {     // 한 쪽 보기: 뒷면에 앞면이 옅게 비친다
    const a = tsize() >> 1, b = Math.round(a * RT); setSize(comp, a, b);
    const c = comp.getContext('2d'); c.fillStyle = '#FBFBFC'; c.fillRect(0, 0, a, b);
    c.save(); c.globalAlpha = .07; c.translate(a, 0); c.scale(-1, 1); c.drawImage(img(n), 0, 0, a, b); c.restore(); return comp;
  });

  const begin = (to, mode, yc = h * .42) => {
    const s0 = spread(page), s1 = spread(to), A = Math.min(s0, s1), B = Math.max(s0, s1);
    if (A === B) return false;
    const [ul, fr] = sides(A), [bk, ur] = sides(B), all = [ul, fr, bk, ur].filter(Boolean);
    if (!curl.ok || calm.matches || !all.every(n => img(n).ok)) return false;
    done();
    const f = s1 > s0;
    turn = { to, mode: mode === 'peek' ? 'peek' : 'drag', yc, A, B, f, fr: single ? A : fr, P: [f ? w : -w, yc], T: null, ul, ur: single ? B : ur };
    turn.T = [...turn.P];
    turn.t = single ? { UL: null, UR: tex(B), FR: tex(A), BK: paper(A) } : { UL: tex(ul), UR: tex(ur), FR: tex(fr), BK: tex(bk) };
    curl.size(W, H, dpr()); frame(performance.now()); glc.style.visibility = 'visible';
    LL.el.style.visibility = LR.el.style.visibility = 'hidden';
    if (!raf) raf = requestAnimationFrame(frame);
    return true;
  };
  const fly = (ok, ms, arc = 0) => {                              // 끝까지 넘어가거나 제자리로
    const t = turn, e = ok === t.f ? -w : w;
    const left = Math.abs(e - t.P[0]) / (2 * w);
    Object.assign(t, { mode: 'auto', ok, P0: [...t.P], P1: [e, t.yc], t0: performance.now(), ms: ms || 260 + 620 * Math.sqrt(left), arc });
    if (ok) flap();
  };
  const frame = now => {
    raf = 0; const t = turn; if (!t) return;
    if (t.mode === 'auto') {
      const q = clamp((now - t.t0) / t.ms, 0, 1), e = t.arc ? q * q * (3 - 2 * q) * .72 + (1 - Math.pow(1 - q, 2.4)) * .28 : 1 - Math.pow(1 - q, 3);
      t.P[0] = lerp(t.P0[0], t.P1[0], e); t.P[1] = lerp(t.P0[1], t.P1[1], e) - t.arc * Math.sin(Math.PI * e);
      if (q >= 1) return end(t.ok);
    } else {
      const k = t.mode === 'peek' ? .16 : .42;
      t.P[0] += (t.T[0] - t.P[0]) * k; t.P[1] += (t.T[1] - t.P[1]) * k;
      if (t.mode === 'peek' && t.off && Math.hypot(t.P[0] - t.T[0], t.P[1] - t.T[1]) < .8) return end(false);
    }
    const f = Curl.fold(w, h, t.P[0], t.P[1], t.yc), p = f.t;
    base = lerp(baseOf(t.A), baseOf(t.B), smooth(0, 1, p)); place();
    if (!single) {
      dim(t.ul ? 1 : smooth(.86, 1, p), t.ur ? 1 : 1 - smooth(0, .14, p)); thick(lerp(t.A, t.B, p));
    }
    curl.draw({ w, h, view: [X, Y, z], f, fade: single ? 1 - smooth(.7, .98, p) : 1, ...t.t });
    raf = requestAnimationFrame(frame);
  };
  const end = ok => {
    const t = turn; if (!t) return;
    turn = null; if (raf) cancelAnimationFrame(raf); raf = 0;
    if (ok) { page = t.to; moved = true; }
    lay(); bound(); place();
    LL.el.style.visibility = LR.el.style.visibility = '';
    requestAnimationFrame(() => { if (!turn) { glc.style.visibility = 'hidden'; } });
  };
  const done = () => { if (turn) end(turn.mode === 'auto' ? turn.ok : false); };

  let going = 0;
  const go = async (to, yc) => {
    to = clamp(to, 1, N); if (edit) edit.close();
    if (turn && turn.mode === 'peek' && turn.to === to) { fly(true, 0, 0); return; }
    done(); if (spread(to) === spread(page)) return;
    const id = ++going, f = spread(to) > spread(page), g = [...sides(spread(to)), ...sides(spread(page))].filter(Boolean);
    if (!g.every(n => img(n).ok)) { const s = setTimeout(() => stage.setAttribute('aria-busy', 'true'), 300); await need(g); clearTimeout(s); stage.removeAttribute('aria-busy'); }
    if (!curl.ok && !calm.matches) await curl.boot();
    if (id !== going || turn) return;
    if (begin(to, 'auto', yc ?? h * .42)) fly(true, single ? 640 : 900, h * .15 * Math.sign(yc ?? 1));
    else { page = to; moved = true; lay(); bound(); place(); if (!calm.matches) book.animate([{ opacity: .35 }, { opacity: 1 }], 180); }
  };
  const step = d => { done(); const s = clamp(spread(page) + d, single ? 1 : 0, last()); go(single ? s : s * 2 || 1); };
  const pageAt = s => single ? s : s * 2 || 1;

  // 종이 넘기는 소리
  let ac = null, sound = false;
  const flap = () => {
    if (!sound) return;
    ac = ac || new AudioContext(); if (ac.state === 'suspended') ac.resume();
    const T = ac.currentTime, n = ac.sampleRate * .5 | 0, b = ac.createBuffer(1, n, ac.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) { const t = i / n; d[i] = (Math.random() * 2 - 1) * (Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.15)), 2) * .55 + Math.exp(-Math.pow((t - .74) / .035, 2)) * .8); }
    const s = ac.createBufferSource(), q = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = b;
    q.type = 'bandpass'; q.Q.value = .7; q.frequency.setValueAtTime(1500, T); q.frequency.linearRampToValueAtTime(4200, T + .3); q.frequency.linearRampToValueAtTime(1300, T + .5);
    g.gain.value = .16; s.connect(q).connect(g).connect(ac.destination); s.start();
  };

  // ───────── 확대 ─────────
  const MAX = 5; let tw = 0;
  const zoomAt = (n, cx = W / 2, cy = H / 2) => {
    n = clamp(n, 1, MAX); const bx = (cx - X) / z, by = (cy - Y) / z; z = n;
    ox = cx - bx * z - W / 2 - base * w * z; oy = cy - by * z - H / 2; if (z < 1.005) { z = 1; ox = oy = 0; } view();
  };
  const zoomTo = (n, cx, cy) => {
    cancelAnimationFrame(tw); done(); n = clamp(n, 1, MAX);
    if (calm.matches) return zoomAt(n, cx, cy);
    const a = z, t0 = performance.now(), f = t => { const q = clamp((t - t0) / 240, 0, 1); zoomAt(a * Math.pow(n / a, 1 - Math.pow(1 - q, 3)), cx, cy); if (q < 1) tw = requestAnimationFrame(f); };
    tw = requestAnimationFrame(f);
  };

  // ───────── 필기구 ─────────
  const INKS = [['#1B1E26', '검정'], ['#0C1F75', '남색'], ['#2470B0', '파랑'], ['#C8402C', '빨강'], ['#21835A', '초록']];
  const KIT = {
    pen: { c: INKS, s: [2.6, 4.2, 7] }, hl: { c: [['#FFE14A', '노랑'], ['#A6EC9C', '연두'], ['#FFB9CF', '분홍'], ['#A6DBFF', '하늘']], s: [20, 30, 44] },
    ul: { c: INKS, s: [2.6, 4.2, 7] }, tx: { c: INKS, s: [22, 28, 38] }, er: { c: null, s: [14, 32, 64] },
  };
  const SZ = ['가늘게', '보통', '굵게'], ST = ['작게', '보통', '크게'];
  let set = { pen: [1, 1], hl: [0, 1], ul: [3, 1], tx: [1, 1], er: [0, 1] };
  try { const s = JSON.parse(localStorage.getItem('pw:kit')); for (const k in set) if (Array.isArray(s?.[k]) && KIT[k].s[s[k][1]] && (!KIT[k].c || KIT[k].c[s[k][0]])) set[k] = s[k]; sound = localStorage.getItem('pw:sound') === '1'; } catch {}
  const keep = () => { try { localStorage.setItem('pw:kit', JSON.stringify(set)); localStorage.setItem('pw:sound', sound ? '1' : '0'); } catch {} };
  const ink = t => ({ c: KIT[t].c?.[set[t][0]][0], w: KIT[t].s[set[t][1]] });
  const tint = () => { for (const b of $$('.tool')) { const t = b.dataset.t; if (KIT[t]?.c) b.style.setProperty(t === 'hl' ? '--h' : '--c', ink(t).c); } };
  const pick = t => {
    if (edit) edit.close(); if (turn && turn.mode === 'peek') end(false);
    tool = t; document.body.dataset.tool = t; cur.className = t === 'er' ? 'er' : '';
    for (const b of $$('.tool')) { const on = b.dataset.t === t; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
    const k = KIT[t]; $('.opts').hidden = !k; tint(); if (!k) return;
    $('#cols').hidden = !k.c;
    $('#cols').replaceChildren(...(k.c || []).map(([c, n], i) => { const b = document.createElement('button'); b.setAttribute('aria-label', n); b.setAttribute('aria-pressed', i === set[t][0]); b.style.setProperty('--v', c); b.append(document.createElement('i')); b.onclick = () => { set[t][0] = i; keep(); pick(t); }; return b; }));
    $('#sizes').replaceChildren(...k.s.map((v, i) => {
      const b = document.createElement('button'); b.setAttribute('aria-label', (t === 'tx' ? ST : SZ)[i]); b.setAttribute('aria-pressed', i === set[t][1]);
      const e = document.createElement(t === 'tx' ? 'span' : 'i');
      if (t === 'tx') { e.textContent = '가'; e.style.fontSize = 13 + i * 5 + 'px'; }
      else if (t === 'ul' || t === 'hl') e.style.cssText = `width:24px;height:${t === 'hl' ? 6 + i * 5 : 2 + i * 2}px;border-radius:${t === 'hl' ? 2 : 9}px`;
      else { const d = t === 'er' ? 9 + i * 7 : 5 + i * 5; e.style.cssText = `width:${d}px;height:${d}px`; }
      b.append(e); b.onclick = () => { set[t][1] = i; keep(); pick(t); }; return b;
    }));
  };
  const hist = () => { $('#bUndo').disabled = !Ink.canUndo(); $('#bRedo').disabled = !Ink.canRedo(); };
  Ink.on(n => { for (const L of [LL, LR]) if (L.n === n) { L.tmp = null; L.paint(); } hist(); mark(); });
  const travel = async redo => {
    if (edit) edit.close(); const n = Ink.peek(redo); if (!n) return;
    if (LL.n !== n && LR.n !== n) await go(n);
    redo ? Ink.redo() : Ink.undo();
  };

  const at = (cx, cy, L) => {                                     // 화면 → 쪽 안 좌표
    const bx = (cx - X) / z, v = ((cy - Y) / z + h / 2) / w * U;
    const F = L || (bx < 0 ? LL : LR), u = (F === LL ? bx + w : bx) / w * U;
    if (!L && (!F.n || u < 0 || u > U || v < 0 || v > U * RT)) return null;
    return { L: F, x: clamp(u, 0, U), y: clamp(v, 0, U * RT) };
  };
  const rowAt = (n, x0, x1, y, top) => {                          // 글줄 찾기
    let best = null, bd = 1e9;
    for (const r of WB.lines[n] || []) {
      if (Math.min(x1, r[2]) - Math.max(x0, r[0]) < Math.min(24, (x1 - x0) * .4)) continue;
      const d = top ? Math.abs(y - r[3]) : y < r[1] - 5 || y > r[3] + 5 ? 1e9 : Math.abs(y - (r[1] + r[3]) / 2);
      if (d < (top ? 15 : 30) && d < bd) { bd = d; best = r; }
    }
    return best;
  };
  const press = (e, a) => {                                       // 펜은 누르는 힘, 손과 마우스는 빠르기
    if (e.pointerType === 'pen' && e.pressure > 0) return clamp(.45 + e.pressure * 1.1, .45, 1.6);
    return clamp(1.18 - (a.v || 0) * .012, .72, 1.18);
  };
  const local = e => { const r = stage.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };

  const trail = e => { const l = e.getCoalescedEvents?.() || []; return l.length ? l : [e]; };   // 한 프레임에 몰린 점까지 모두
  const drawStart = (e, cx, cy) => {
    const p = at(cx, cy); if (!p) return null;
    const k = ink(tool), s = { t: tool, c: k.c, w: k.w, p: [p.x, p.y, 1] };
    return { type: 'draw', L: p.L, s, sx: p.x, sy: p.y, n: p.L.n, v: 0 };
  };
  const drawMove = (e, a) => {
    for (const q of trail(e)) {
      const [cx, cy] = local(q), p = at(cx, cy, a.L);
      if (a.s.t === 'ul') {
        let y = p.y; const dx = p.x - a.sx;
        if (Math.abs(p.y - a.sy) < Math.abs(dx) * .14 + 8) y = a.sy;
        let y0 = a.sy;
        if (y === a.sy) { const r = rowAt(a.n, Math.min(a.sx, p.x), Math.max(a.sx, p.x), a.sy, true); if (r) y = y0 = r[3] + 1; }
        a.s.p = [a.sx, y0, 1, p.x, y, 1]; continue;
      }
      const m = a.s.p.length, lx = a.s.p[m - 3], ly = a.s.p[m - 2], d = Math.hypot(p.x - lx, p.y - ly);
      if (d < .9) continue;
      a.v = lerp(a.v, d, .35); const f = e.pointerType === 'pen' ? .75 : .58;
      a.s.p.push(+(lx + (p.x - lx) * f).toFixed(1), +(ly + (p.y - ly) * f).toFixed(1), +lerp(a.s.p[m - 1], press(q, a), .3).toFixed(2)); a.end = p;
    }
    if (!a.raf) a.raf = requestAnimationFrame(() => { a.raf = 0; if (act === a) a.L.draft(a.s); });
  };
  const drawEnd = a => {
    cancelAnimationFrame(a.raf); const s = a.s, p = s.p, n = p.length;
    if (s.t === 'ul') { if (n < 6 || Math.hypot(p[3] - p[0], p[4] - p[1]) < 8) { a.L.draft(null); return; } if (p[3] < p[0]) s.p = [p[3], p[4], 1, p[0], p[1], 1]; }
    else if (a.end) p.push(+a.end.x.toFixed(1), +a.end.y.toFixed(1), p[n - 1]);
    if (s.t === 'hl' && n > 3) {                                  // 글줄을 따라 그었으면 글줄에 딱 맞춘다
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, sy = 0; const m = s.p.length / 3;
      for (let i = 0; i < s.p.length; i += 3) { x0 = Math.min(x0, s.p[i]); x1 = Math.max(x1, s.p[i]); y0 = Math.min(y0, s.p[i + 1]); y1 = Math.max(y1, s.p[i + 1]); sy += s.p[i + 1] / m; }
      if (x1 - x0 > 28 && y1 - y0 < 30 && y1 - y0 < (x1 - x0) * .4) {
        const r = rowAt(a.n, x0, x1, sy);
        if (r) { s.w = Math.round(clamp((r[3] - r[1]) * 1.02, 16, 60)); sy = (r[1] + r[3]) / 2; if (x0 - r[0] < 14) x0 = r[0] - 3; if (r[2] - x1 < 14) x1 = r[2] + 3; }
        s.p = [x0, sy, 1, x1, sy, 1];
      }
    }
    s.p = Ink.dens(s.p.map(v => +v.toFixed(2)));
    Ink.commit(a.n, Ink.get(a.n), [...Ink.get(a.n), s]); a.L.draft(null); first();
  };
  const first = () => {
    if (!stored && !warned) { warned = true; say('이 창에서는 필기가 저장되지 않아요. 창을 닫기 전에 파일로 내려받으세요.', 5200); }
    if (stored && !warned) { warned = true; if (!/firefox/i.test(navigator.userAgent)) navigator.storage?.persist?.().catch(() => {}); }
  };
  const rubMove = (e, a) => {
    for (const q of trail(e)) { const [cx, cy] = local(q), p = at(cx, cy, a.L); a.L.tmp = Ink.rub(a.L.tmp, a.x, a.y, p.x, p.y, a.r); a.x = p.x; a.y = p.y; }
    if (!a.raf) a.raf = requestAnimationFrame(() => { a.raf = 0; if (act === a) a.L.paint(); });
  };

  // ── 글자 ──
  let edit = null;
  const wrap = s => {                                             // 쪽 오른쪽 끝에서 줄을 바꾼다
    const max = (s.r || U - 14) - s.x, wide = v => Ink.box({ ...s, v })[2] - s.x, out = [];
    for (let l of s.v.split('\n')) {
      while (l && wide(l) > max) {
        let i = l.length; while (i > 1 && wide(l.slice(0, i)) > max) i--;
        const sp = l.lastIndexOf(' ', i); const c = sp > 0 && sp > i * .4 ? sp : i;
        out.push(l.slice(0, c)); l = l.slice(c).replace(/^ /, '');
      }
      out.push(l);
    }
    return { ...s, v: out.join('\n') };
  };
  const seat = (n, x, y, k) => {                                  // 누른 곳 바로 아래 줄에 글자를 앉힌다
    const s = { t: 'tx', c: k.c, s: k.w, x: +x.toFixed(1), y: +clamp(y - k.w * .75, 0, U * RT - k.w * 1.4).toFixed(1), v: '' }, g = WB.rules[n] || [];
    let b = null; for (const r of g) if (x > r[0] - 8 && x < r[1] + 8 && r[2] - y > -8 && r[2] - y < 50 && (!b || r[2] < b[2])) b = r;
    if (!b || g.some(r => r !== b && b[2] - r[2] > 0 && b[2] - r[2] < k.w * .9 && r[0] < x && r[1] > x)) return s;
    s.y = +(b[2] - 9 - k.w * 1.02).toFixed(1); s.r = b[1]; if (x - b[0] < 46) s.x = b[0] + 7;
    const d = Math.min(...g.filter(r => Math.abs(r[0] - b[0]) < 3 && Math.abs(r[1] - b[1]) < 3 && r[2] > b[2] + 20).map(r => r[2] - b[2])); if (d < 72 && d > k.w * 1.05) s.l = d;
    return s;
  };
  const write = (L, s, old) => {
    const n = L.n, before = Ink.get(n), rest = old ? before.filter(q => q !== old) : before;
    if (old) { L.tmp = rest; L.paint(); }
    const t = document.createElement('textarea'); t.className = 'txt'; t.value = s.v; t.spellcheck = false; t.setAttribute('aria-label', '글자 쓰기');
    edit = {
      fit() {
        const k = w * zl / U, b = Ink.box({ ...s, v: t.value || '가' }), max = (s.r || U - 14) - s.x, lh = Ink.gap(s);
        t.style.cssText = `left:${s.x * k}px;top:${(s.y + s.s * .6645 - lh / 2) * k}px;line-height:${lh * k}px;color:${s.c};font-size:${s.s * k}px;white-space:pre-wrap;overflow-wrap:anywhere;word-break:keep-all;width:${Math.min(max, b[2] - b[0] + s.s * .6) * k}px;height:0`;
        t.style.height = Math.max(t.scrollHeight, lh * k) + 'px';
      },
      close() {
        if (!edit) return; edit = null; const v = t.value.replace(/\s+$/, ''); t.remove(); L.tmp = null;
        const now = v ? wrap({ ...s, v }) : null;
        if (old && now && now.v === old.v) { L.paint(); return; }
        if (!old && !now) return;
        Ink.commit(n, before, now ? [...rest, now] : rest); if (L.n === n) L.paint(); first();
      },
    };
    t.oninput = () => edit?.fit(); t.onblur = () => edit?.close();
    t.onkeydown = e => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); edit?.close(); } };
    L.el.append(t); edit.fit(); t.focus({ preventScroll: true }); stage.scrollTop = 0;
  };
  const hitText = p => { const l = Ink.get(p.L.n); for (let i = l.length - 1; i >= 0; i--) if (l[i].t === 'tx') { const b = Ink.box(l[i]); if (p.x > b[0] - 8 && p.x < b[2] + 8 && p.y > b[1] - 4 && p.y < b[3] + 4) return l[i]; } return null; };

  // ───────── 손짓 ─────────
  const pts = new Map(); let tap = { t: 0, x: 0, y: 0 };
  const ring = (cx, cy, on = true) => {
    const k = KIT[tool]; if (!k || tool === 'ul' || tool === 'tx') return cur.classList.remove('on');
    const d = Math.max(5, (tool === 'er' ? ink('er').w * 2 : ink(tool).w) * w * z / U);
    cur.style.cssText = `width:${d}px;height:${d}px;transform:translate(${cx - d / 2}px,${cy - d / 2}px)` + (tool === 'er' ? '' : `;background:${ink(tool).c}`) + (tool === 'hl' ? ';mix-blend-mode:multiply;border-radius:3px' : '');
    cur.classList.toggle('on', on && !!at(cx, cy));
  };
  const quit = () => {                                            // 하던 획을 거둔다(두 번째 손가락이 닿으면)
    const a = act; act = null; if (!a) return; if (a.raf) cancelAnimationFrame(a.raf);
    if (a.type === 'draw') a.L.draft(null);
    if (a.type === 'rub' || a.type === 'move') { a.L.tmp = null; a.L.paint(); }
    if (a.type === 'turn' && turn) fly(false);
    stage.classList.remove('drag');
  };
  stage.addEventListener('pointerdown', e => {
    if (e.button || e.target.closest('.turn,.txt')) return;
    shut(); cancelAnimationFrame(tw);
    if (e.pointerType === 'pen') penSeen = true;
    const [cx, cy] = local(e); pts.set(e.pointerId, [cx, cy]);
    if (pts.size === 2) {
      quit(); done(); const [a, b] = [...pts.values()];
      act = { type: 'pinch', d: Math.hypot(a[0] - b[0], a[1] - b[1]), z, m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; return;
    }
    if (pts.size > 2 || act) return;
    if (edit) { edit.close(); act = { type: 'none' }; return; }
    const hand = tool === 'hand' || (penSeen && e.pointerType === 'touch');
    if (!hand) { done(); e.preventDefault(); try { stage.setPointerCapture(e.pointerId); } catch {} }
    if (hand) { if (turn && turn.mode === 'auto') done(); act = { type: 'tap', x: cx, y: cy, t: e.timeStamp, link: e.target.closest('.links button') }; return; }
    if (tool === 'tx') { const p = at(cx, cy); if (!p) return; const s = hitText(p); act = { type: 'text', L: p.L, x: p.x, y: p.y, s, cx, cy }; return; }
    if (tool === 'er') { const p = at(cx, cy); if (!p) return; act = { type: 'rub', L: p.L, n: p.L.n, x: p.x, y: p.y, r: ink('er').w, b: Ink.get(p.L.n) }; p.L.tmp = act.b; rubMove(e, act); ring(cx, cy); return; }
    act = drawStart(e, cx, cy); if (act && tool !== 'ul') act.L.draft(act.s);
  });
  addEventListener('pointermove', e => {
    const [cx, cy] = local(e);
    if (!pts.has(e.pointerId)) { if (e.pointerType !== 'touch' && e.target.closest?.('#stage')) { ring(cx, cy); hover(cx, cy, e); } else if (e.pointerType !== 'touch') { cur.classList.remove('on'); hover(-1, -1, e); } return; }
    const o = pts.get(e.pointerId); pts.set(e.pointerId, [cx, cy]);
    const a = act; if (!a) return;
    if (a.type === 'pinch') {
      if (pts.size < 2) return; const [p, q] = [...pts.values()], d = Math.hypot(p[0] - q[0], p[1] - q[1]), m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      ox += m[0] - a.m[0]; oy += m[1] - a.m[1]; a.m = m; place(); zoomAt(a.z * d / Math.max(30, a.d), m[0], m[1]); return;
    }
    if (a.type === 'tap') {
      const dx = cx - a.x, dy = cy - a.y; if (Math.hypot(dx, dy) < 7) return;
      try { stage.setPointerCapture(e.pointerId); } catch {}
      if (z > 1.02) { if (turn) end(false); a.type = 'pan'; stage.classList.add('drag'); }
      else if (Math.abs(dx) > Math.abs(dy) * .7) {
        const f = dx < 0, s = spread(page) + (f ? 1 : -1); if (s < (single ? 1 : 0) || s > last()) { a.type = 'none'; return; }
        const yc = clamp((a.y - Y) / z, -h * .48, h * .48), gx = (a.x - X) / z, from = turn && turn.mode === 'peek' && turn.f === f ? turn : null;
        if (from) { from.mode = 'drag'; from.off = false; } else if (!begin(pageAt(s), 'drag', yc)) { a.type = 'none'; go(pageAt(s)); return; }
        a.type = 'turn'; a.f = f; a.gx = gx; a.gy = cy; a.v = 0; a.lx = cx; a.lt = e.timeStamp; stage.classList.add('drag');
      } else { a.type = 'none'; return; }
    }
    if (a.type === 'pan') { ox += cx - o[0]; oy += cy - o[1]; view(); return; }
    if (a.type === 'turn' && turn) {
      const fx = (cx - X) / z, span = a.f ? (single ? Math.max(a.gx, w * .45) : a.gx + w * .85) : (single ? Math.max(w - a.gx, w * .45) : w * .85 - a.gx);
      const q = clamp((a.f ? a.gx - fx : fx - a.gx) / Math.max(60, span), 0, 1);
      turn.T = [a.f ? w - 2 * w * q : -w + 2 * w * q, turn.yc + clamp((cy - a.gy) / z, -h * .5, h * .5) * Math.min(1, q * 5)];
      const dt = e.timeStamp - a.lt; if (dt > 0) { a.v = lerp(a.v, (cx - a.lx) / dt, .5); a.lx = cx; a.lt = e.timeStamp; } a.q = q; return;
    }
    if (a.type === 'draw') { ring(cx, cy); return drawMove(e, a); }
    if (a.type === 'rub') { ring(cx, cy); return rubMove(e, a); }
    if (a.type === 'text' || a.type === 'move') {
      if (!a.s) return; if (a.type === 'text') { if (Math.hypot(cx - a.cx, cy - a.cy) < 6) return; a.type = 'move'; a.b = Ink.get(a.L.n); }
      const p = at(cx, cy, a.L); a.o = { ...a.s, r: undefined, x: clamp(a.s.x + p.x - a.x, 0, U - 20), y: clamp(a.s.y + p.y - a.y, 0, U * RT - 20) };
      a.L.tmp = a.b.map(q => q === a.s ? a.o : q); a.L.paint();
    }
  });
  const up = e => {
    if (!pts.has(e.pointerId)) return; pts.delete(e.pointerId); if (e.pointerType !== 'mouse') cur.classList.remove('on');
    const a = act, [cx, cy] = local(e); if (!a) return;
    if (a.type === 'pinch') { if (pts.size === 0) act = null; else if (pts.size === 1) act = { type: z > 1.02 ? 'pan' : 'none' }; return; }
    act = null; stage.classList.remove('drag');
    if (e.type === 'pointercancel') { act = a; quit(); return; }
    if (a.type === 'turn' && turn) { const v = a.v * (a.f ? -1 : 1); fly(v > .35 || (v > -.35 && a.q > .42)); return; }
    if (a.type === 'draw') return drawEnd(a);
    if (a.type === 'rub') { if (a.raf) cancelAnimationFrame(a.raf); const t = a.L.tmp; a.L.tmp = null; if (t !== a.b) Ink.commit(a.n, a.b, t); else a.L.paint(); return; }
    if (a.type === 'move') {
      a.L.tmp = null; const o = a.o, m = (WB.rules[a.L.n] || []).filter(r => o.x > r[0] - 8 && o.x < r[1]).map(r => r[2] - 9 - o.s * 1.02).find(v => Math.abs(v - o.y) < 16);   // 줄 가까이 놓으면 줄에 맞춘다
      a.o = { ...o, x: +o.x.toFixed(1), y: +(m ?? o.y).toFixed(1) }; Ink.commit(a.L.n, a.b, a.b.map(q => q === a.s ? a.o : q)); return; }
    if (a.type === 'text') { const k = ink('tx'); write(a.L, a.s ? { ...a.s } : seat(a.L.n, a.x, a.y, k), a.s); return; }
    if (a.type !== 'tap') return;
    if (a.link) return void go(+a.link.dataset.to);
    if (z <= 1.02) {                                              // 바깥 가장자리를 누르면 넘어간다
      const bx = (cx - X) / z, l = single ? 0 : LL.n ? -w : 0, r = single || LR.n ? w : 0, m = w * (single ? .2 : .16);
      if (bx > r - m && spread(page) < last()) return void go(pageAt(spread(page) + 1), clamp(cy - Y, -h * .46, h * .46));
      if (bx < l + m && spread(page) > (single ? 1 : 0)) return void go(pageAt(spread(page) - 1), clamp(cy - Y, -h * .46, h * .46));
    }
    if (e.timeStamp - tap.t < 320 && Math.hypot(cx - tap.x, cy - tap.y) < 30) { tap.t = 0; zoomTo(z > 1.02 ? 1 : 2.2, cx, cy); } else tap = { t: e.timeStamp, x: cx, y: cy };
  };
  addEventListener('pointerup', up); addEventListener('pointercancel', up);
  stage.addEventListener('contextmenu', e => e.preventDefault());
  stage.addEventListener('dragstart', e => e.preventDefault());
  for (const t of ['gesturestart', 'gesturechange']) addEventListener(t, e => e.preventDefault(), { passive: false });

  // 모서리에 마우스를 대면 살짝 들린다
  const lift = (to, f, yc) => { if (!begin(to, 'peek', yc)) return false; turn.T = [f ? w - w * .13 : -w + w * .13, yc - Math.sign(yc) * w * .1]; turn.off = false; return true; };
  const hover = (cx, cy, e) => {
    if (tool !== 'hand' || z > 1.02 || act || e.pointerType !== 'mouse' || single) { if (turn?.mode === 'peek' && !turn.off && !act) drop(); return; }
    const bx = (cx - X) / z, by = cy - Y, near = Math.abs(by) < h / 2 + 6 && Math.abs(by) > h / 2 - w * .2, k = w * .2;
    const f = near && bx > w - k && bx < w + 6 ? 1 : near && bx < -w + k && bx > -w - 6 ? -1 : 0;
    if (turn) { if (turn.mode !== 'peek') return; const same = f && turn.f === f > 0; if (same) turn.off && lift2(); else if (!turn.off) drop(); return; }
    if (!f) return; const s = spread(page) + f; if (s < 0 || s > last() || (f < 0 ? !LL.n : !LR.n)) return;
    lift(pageAt(s), f > 0, Math.sign(by) * h * .495);
  };
  const drop = () => { if (turn?.mode === 'peek') { turn.off = true; turn.T = [turn.f ? w : -w, turn.yc]; } };
  const lift2 = () => { turn.off = false; turn.T = [turn.f ? w - w * .13 : -w + w * .13, turn.yc - Math.sign(turn.yc) * w * .1]; };

  let roll = 0, lock = 0;
  stage.addEventListener('wheel', e => {
    e.preventDefault(); const [cx, cy] = local(e), u = e.deltaMode === 1 ? 32 : 1;
    if (e.ctrlKey || e.metaKey) { done(); zoomAt(z * Math.exp(-clamp(e.deltaY * u, -60, 60) * .0075), cx, cy); return; }
    if (z > 1.02) { ox -= e.deltaX * u; oy -= e.deltaY * u; view(); return; }
    if (e.timeStamp < lock) return; roll += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX * u : e.deltaY * u;
    if (Math.abs(roll) > 70) { step(Math.sign(roll)); roll = 0; lock = e.timeStamp + 650; }
  }, { passive: false });

  // ───────── 차례 · 메뉴 ─────────
  const toc = $('#toc'), menu = $('#menu'), rows = [];
  for (const [name, a, b, c] of WB.groups) {
    const t = document.createElement('h2'); t.textContent = name; t.style.setProperty('--g', c); toc.append(t);
    for (let n = a; n <= b; n++) {
      const e = document.createElement('button'); e.dataset.to = n;
      const i = new Image(); i.loading = 'lazy'; i.alt = ''; i.width = 34; i.height = 50; i.src = src(n, 'th/');
      const s = document.createElement('span'), p = document.createElement('span'); s.textContent = WB.titles[n - 1]; p.textContent = n; e.append(i, s, p); toc.append(e); rows[n] = e;
    }
  }
  function mark() {
    const [l, r] = sides(spread(page)), used = new Set(Ink.used());
    rows.forEach((e, n) => {
      n === l || n === r ? e.setAttribute('aria-current', 'page') : e.removeAttribute('aria-current');
      const d = e.children[1].querySelector('i'); if (used.has(n) && !d) { const i = document.createElement('i'); i.title = '내 필기'; e.children[1].append(i); } else if (!used.has(n) && d) d.remove();
    });
  }
  const tocSet = on => { toc.classList.toggle('open', on); toc.inert = !on; $('#bToc').setAttribute('aria-expanded', on); if (on) { const e = rows[page]; e.scrollIntoView({ block: 'center' }); e.focus({ preventScroll: true }); } };
  const menuSet = on => { menu.hidden = !on; $('#bMore').setAttribute('aria-expanded', on); if (on) menu.querySelector('button').focus({ preventScroll: true }); };
  const shut = () => { if (toc.classList.contains('open')) tocSet(false); if (!menu.hidden) menuSet(false); };
  toc.onclick = e => { const b = e.target.closest('button'); if (b) { tocSet(false); go(+b.dataset.to); } };
  $('#bToc').onclick = () => { menuSet(false); tocSet(!toc.classList.contains('open')); };
  $('#bMore').onclick = () => { tocSet(false); menuSet(menu.hidden); };
  document.addEventListener('pointerdown', e => { if (!menu.hidden && !e.target.closest('#menu,#bMore')) menuSet(false); });

  let hush = 0;
  const say = (t, ms = 2600) => { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(hush); if (ms) hush = setTimeout(() => e.classList.remove('on'), ms); };
  const ask = (t, yes) => new Promise(ok => { const d = $('#ask'); d.querySelector('p').textContent = t; d.querySelector('.go').textContent = yes; d.returnValue = 'n'; d.onclose = () => ok(d.returnValue === 'y'); for (const b of d.querySelectorAll('button')) b.onclick = () => d.close(b.value); d.showModal(); });
  const stamp = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const DO = {
    async clear() {
      const g = [LL.n, LR.n].filter(n => n && Ink.get(n).length); if (!g.length) return say('이 쪽에는 필기가 없어요.');
      if (await ask(`${g.join(', ')}쪽 필기를 지울까요?`, '지우기')) for (const n of g) Ink.commit(n, Ink.get(n), []);
    },
    async clearall() {
      const g = Ink.used(); if (!g.length) return say('지울 필기가 없어요.');
      if (await ask(`${g.length}개 쪽의 필기를 모두 지울까요?\n되돌릴 수 없어요.`, '모두 지우기')) { Ink.replaceAll(new Map()); hist(); say('모두 지웠어요.'); }
    },
    async pdf() {
      say('PDF를 준비하고 있어요.', 0); const box = $('#print'), urls = []; box.replaceChildren();
      try {
        for (let n = 1; n <= N; n++) {
          const d = document.createElement('div'), i = new Image(); i.alt = `${n}쪽`;
          if (Ink.get(n).length) {
            const hi = new Image(); hi.src = src(n, 'hi/'); await hi.decode();
            const c = document.createElement('canvas'); c.width = 1800; c.height = Math.round(1800 * RT); const x = c.getContext('2d');
            x.drawImage(hi, 0, 0, c.width, c.height); x.globalCompositeOperation = 'multiply'; Ink.paint(x, Ink.get(n), 1.8, 'hl'); x.globalCompositeOperation = 'source-over'; Ink.paint(x, Ink.get(n), 1.8, 'ink');
            const b = await new Promise(ok => c.toBlob(ok, 'image/jpeg', .92)); c.width = c.height = 1; const u = URL.createObjectURL(b); urls.push(u); i.src = u;
          } else i.src = src(n);
          d.append(i); box.append(d); await i.decode();
        }
        $('#toast').classList.remove('on'); await new Promise(r => setTimeout(r, 250));
        addEventListener('afterprint', () => { box.replaceChildren(); urls.forEach(URL.revokeObjectURL); }, { once: true }); print();
      } catch { box.replaceChildren(); say('PDF를 만들지 못했어요. 인터넷 연결을 확인하세요.', 4000); }
    },
    save() {
      if (!Ink.used().length) return say('아직 필기가 없어요.');
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(Ink.dump())], { type: 'application/json' })); a.download = `워크북 필기 ${stamp()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    },
    load() { $('#file').click(); },
    sound() { sound = !sound; keep(); $('[data-m=sound]').setAttribute('aria-checked', sound); if (sound) flap(); return true; },
    async offline() {
      if (!('caches' in window) || !navigator.serviceWorker) return say('이 브라우저에서는 쓸 수 없어요.');
      try {
        await navigator.serviceWorker.ready; const c = await caches.open('pw-pages-' + WB.v); let k = 0; const all = [...Array(N)].flatMap((_, i) => [src(i + 1), src(i + 1, 'th/')]);
        const run = async () => { while (all.length) { const u = all.shift(); if (!await c.match(u)) { const r = await fetch(u); if (!r.ok) throw 0; await c.put(u, r); } say(`내려받는 중 ${Math.round(++k / N / 2 * 100)}%`, 0); } };
        await Promise.all([run(), run(), run(), run()]); say('이제 인터넷 없이도 볼 수 있어요.', 3600);
      } catch { say('내려받지 못했어요. 연결을 확인하고 다시 눌러 주세요.', 4000); }
    },
  };
  menu.onclick = e => { const b = e.target.closest('[data-m]'); if (b) { if (DO[b.dataset.m]() !== true) menuSet(false); } };
  $('#file').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    let m = null; try { if (f.size < 60e6) m = Ink.clean(JSON.parse(await f.text())); } catch {}
    if (!m || !m.size) return say('이 책의 필기 파일이 아니에요.', 3600);
    if (Ink.used().length && !await ask('지금 필기를 지우고\n불러온 필기로 바꿀까요?', '바꾸기')) return;
    Ink.replaceAll(m); hist(); say(`${m.size}개 쪽의 필기를 불러왔어요.`); go(Math.min(...m.keys()));
  };

  // ───────── 단추 · 글쇠 ─────────
  for (const b of $$('.tool')) b.onclick = () => pick(b.dataset.t);
  $('#bPrev').onclick = $('#bPrev2').onclick = () => step(-1); $('#bNext').onclick = $('#bNext2').onclick = () => step(1);
  $('#bIn').onclick = () => zoomTo(z * 1.4); $('#bOut').onclick = () => zoomTo(z / 1.4); $('#bFit').onclick = () => zoomTo(1);
  $('#bUndo').onclick = () => travel(false); $('#bRedo').onclick = () => travel(true);
  const root = document.documentElement;
  if (!root.requestFullscreen) $('#bFull').hidden = true;
  $('#bFull').onclick = () => document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen().catch(() => {});
  const ip = $('#iPage'), jump = () => { const n = parseInt(ip.value, 10); if (n >= 1 && n <= N) go(n); ip.value = label(page); };
  ip.onfocus = () => ip.select(); ip.onblur = () => { ip.value = label(page); };
  $('#pager').onsubmit = e => { e.preventDefault(); jump(); ip.blur(); };
  book.addEventListener('click', e => { const b = e.target.closest('.links button'); if (b && e.detail === 0) go(+b.dataset.to); });
  const KEY = { ArrowRight: () => step(1), PageDown: () => step(1), ' ': () => step(1), ArrowLeft: () => step(-1), PageUp: () => step(-1), Home: () => go(1), End: () => go(N), '+': () => zoomTo(z * 1.4), '=': () => zoomTo(z * 1.4), '-': () => zoomTo(z / 1.4), 0: () => zoomTo(1), 1: () => pick('hand'), 2: () => pick('pen'), 3: () => pick('hl'), 4: () => pick('ul'), 5: () => pick('tx'), 6: () => pick('er'), f: () => $('#bFull').click(), t: () => $('#bToc').click() };
  addEventListener('keydown', e => {
    if (e.target.matches('input,textarea') || $('#ask').open) return;
    if (e.key === 'Escape') { if (toc.classList.contains('open')) { tocSet(false); $('#bToc').focus(); } else if (!menu.hidden) { menuSet(false); $('#bMore').focus(); } else if (z > 1.02) zoomTo(1); else pick('hand'); return; }
    if (e.ctrlKey || e.metaKey) { const k = e.key.toLowerCase(); if (k === 'z') { e.preventDefault(); travel(e.shiftKey); } else if (k === 'y') { e.preventDefault(); travel(true); } return; }
    if (e.altKey || (e.key === ' ' && e.target.closest('button'))) return;
    const f = KEY[e.key.length === 1 ? e.key.toLowerCase() : e.key]; if (f) { e.preventDefault(); f(); }
  });
  addEventListener('hashchange', () => { const n = parseInt(location.hash.slice(1), 10); if (n >= 1 && n <= N && spread(n) !== spread(page)) go(n); });

  // ───────── 시작 ─────────
  (async () => {
    const n = parseInt(location.hash.slice(1), 10); if (n >= 1 && n <= N) page = n;
    $('[data-m=sound]').setAttribute('aria-checked', sound); pick('hand'); hist();
    const got = Ink.load(); measure(); await need(sides(spread(page)));
    document.body.classList.add('ready');
    if (!calm.matches) book.animate([{ opacity: 0, translate: '0 26px' }, { opacity: 1, translate: '0 0' }], { duration: 620, easing: 'cubic-bezier(.2,.8,.2,1)' });
    stored = await got; LL.paint(); LR.paint(); mark();
    setTimeout(() => curl.boot().then(warm), calm.matches ? 0 : 680);
    new ResizeObserver(() => { const r = stage.getBoundingClientRect(); if (Math.abs(r.width - W) > .5 || Math.abs(r.height - H) > .5) measure(); }).observe(stage);
    document.fonts?.load('500 20px WB', '가').then(() => { LL.paint(); LR.paint(); }).catch(() => {});
    setTimeout(async () => {                                      // 처음 한 번, 표지가 살짝 들렸다 내려온다
      if (moved || turn || act || page !== 1 || calm.matches) return; await Promise.all([need([2, 3]), curl.boot()]);
      if (!moved && !turn && !act && page === 1 && z === 1 && lift(pageAt(spread(1) + 1), true, h * .495)) setTimeout(drop, 900);
    }, 1100);
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => {});
  })();
})();
