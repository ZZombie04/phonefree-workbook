/* 필기: 획을 좌표로 들고 있다가 어느 배율에서든 다시 그린다.
   쪽 너비를 1000으로 본 단위를 쓴다. 저장은 이 브라우저의 IndexedDB 뿐, 밖으로 보내는 코드는 없다. */
(() => {
  'use strict';
  const FONT = '"WB","Apple SD Gothic Neo","Malgun Gothic",sans-serif', LH = 1.32;
  const pages = new Map(), ver = new Map(), subs = [];
  let db = null, dirty = new Set(), timer = 0;

  // ── 저장 ──
  const open = () => new Promise(ok => {
    let r; try { r = indexedDB.open('phonefree-workbook', 1); } catch { return ok(null); }
    r.onupgradeneeded = () => r.result.createObjectStore('pages');
    r.onsuccess = () => ok(r.result); r.onerror = r.onblocked = () => ok(null);
  });
  const load = async () => {
    db = await open(); if (!db) return false;
    await new Promise(ok => {
      const c = db.transaction('pages').objectStore('pages').openCursor();
      c.onsuccess = () => { const k = c.result; if (!k) return ok(); if (Array.isArray(k.value) && k.value.length) pages.set(+k.key, k.value); k.continue(); };
      c.onerror = () => ok();
    });
    return true;
  };
  const flush = () => {
    clearTimeout(timer); timer = 0;
    if (!db || !dirty.size) return;
    const st = db.transaction('pages', 'readwrite').objectStore('pages');
    for (const n of dirty) { const v = pages.get(n); v && v.length ? st.put(v, n) : st.delete(n); }
    dirty.clear();
  };
  addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => document.hidden && flush());

  const get = n => pages.get(n) || [];
  const set = (n, list) => {
    list.length ? pages.set(n, list) : pages.delete(n);
    ver.set(n, (ver.get(n) || 0) + 1); dirty.add(n);
    if (!timer) timer = setTimeout(flush, 350);
    subs.forEach(f => f(n));
  };

  // ── 되돌리기 ──
  const undo = [], redo = [];
  const commit = (n, before, after) => { if (before === after) return; undo.push([n, before, after]); if (undo.length > 300) undo.shift(); redo.length = 0; set(n, after); };
  const step = (from, to, i) => { const e = from.pop(); if (!e) return null; to.push(e); set(e[0], e[i]); return e[0]; };

  // ── 획 ──
  const dens = (p, gap = 5) => {                       // 점 사이를 고르게(지우개가 일부만 지울 수 있게)
    const o = [p[0], p[1], p[2]];
    for (let i = 3; i < p.length; i += 3) {
      const x0 = p[i - 3], y0 = p[i - 2], a = p[i - 1], x = p[i], y = p[i + 1], b = p[i + 2], n = Math.max(1, Math.ceil(Math.hypot(x - x0, y - y0) / gap));
      for (let k = 1; k <= n; k++) { const t = k / n; o.push(+(x0 + (x - x0) * t).toFixed(1), +(y0 + (y - y0) * t).toFixed(1), +(a + (b - a) * t).toFixed(2)); }
    }
    return o;
  };
  const stroke = (c, s, k) => {
    const p = s.p, n = p.length / 3;
    c.strokeStyle = c.fillStyle = s.c; c.lineJoin = 'round'; c.lineCap = s.t === 'hl' ? 'butt' : 'round';
    if (n === 1) { c.beginPath(); c.arc(p[0] * k, p[1] * k, s.w * k * (s.t === 'pen' ? p[2] : 1) / 2, 0, 7); c.fill(); return; }
    if (s.t !== 'pen') {
      c.lineWidth = s.w * k; c.beginPath(); c.moveTo(p[0] * k, p[1] * k);
      for (let i = 1; i < n - 1; i++) { const x = p[i * 3], y = p[i * 3 + 1]; c.quadraticCurveTo(x * k, y * k, (x + p[i * 3 + 3]) / 2 * k, (y + p[i * 3 + 4]) / 2 * k); }
      c.lineTo(p[n * 3 - 3] * k, p[n * 3 - 2] * k); c.stroke(); return;
    }
    let mx = p[0], my = p[1];
    for (let i = 1; i < n; i++) {
      const x0 = p[i * 3 - 3], y0 = p[i * 3 - 2], nx = i < n - 1 ? (x0 + p[i * 3]) / 2 : p[i * 3], ny = i < n - 1 ? (y0 + p[i * 3 + 1]) / 2 : p[i * 3 + 1];
      c.lineWidth = Math.max(.5, s.w * k * p[i * 3 + 2]); c.beginPath(); c.moveTo(mx * k, my * k); c.quadraticCurveTo(x0 * k, y0 * k, nx * k, ny * k); c.stroke(); mx = nx; my = ny;
    }
  };
  const gap = s => s.l || s.s * LH;                     // 글자 줄 간격(워크북 줄에 맞추면 그 간격)
  const words = (c, s, k) => {
    c.fillStyle = s.c; c.textBaseline = 'alphabetic'; c.font = `500 ${s.s * k}px ${FONT}`;
    s.v.split('\n').forEach((l, i) => c.fillText(l, s.x * k, (s.y + s.s * 1.02 + gap(s) * i) * k));
  };
  const mc = document.createElement('canvas').getContext('2d');
  const box = s => { mc.font = `500 100px ${FONT}`; const L = s.v.split('\n'); return [s.x, s.y, s.x + Math.max(...L.map(l => mc.measureText(l).width)) * s.s / 100, s.y + s.s * LH + (L.length - 1) * gap(s)]; };
  const paint = (c, list, k, layer) => { for (const s of list) { if (layer === 'hl' ? s.t !== 'hl' : s.t === 'hl') continue; s.t === 'tx' ? words(c, s, k) : stroke(c, s, k); } };

  // ── 지우개: 닿은 점만 덜어 내고 남은 획을 나눈다 ──
  const near = (x, y, a, b, c, d) => { const u = c - a, v = d - b, q = u * u + v * v, t = q ? Math.max(0, Math.min(1, ((x - a) * u + (y - b) * v) / q)) : 0; return Math.hypot(x - a - u * t, y - b - v * t); };
  const rub = (list, ax, ay, bx, by, r) => {
    let hit = false; const out = [];
    for (const s of list) {
      if (s.t === 'tx') {
        const [x0, y0, x1, y1] = box(s), cx = Math.max(x0, Math.min(x1, bx)), cy = Math.max(y0, Math.min(y1, by));
        if (Math.hypot(cx - bx, cy - by) < r * .5) { hit = true; continue; }
        out.push(s); continue;
      }
      const p = s.p, lim = r + (s.t === 'hl' ? s.w * .3 : s.w / 2); let cur = [], cut = false; const parts = [];
      for (let i = 0; i < p.length; i += 3) {
        if (near(p[i], p[i + 1], ax, ay, bx, by) < lim) { cut = true; if (cur.length) parts.push(cur); cur = []; } else cur.push(p[i], p[i + 1], p[i + 2]);
      }
      if (!cut) { out.push(s); continue; }
      hit = true; if (cur.length) parts.push(cur);
      for (const q of parts) if (q.length > 3) out.push({ ...s, p: q });
    }
    return hit ? out : list;
  };

  // 받은 파일이 우리 필기 모양인지 확인하고 필요한 값만 남긴다
  const num = v => typeof v === 'number' && isFinite(v), hex = v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
  const clean = o => {
    const r = new Map(); if (!o || o.app !== 'phonefree-workbook' || typeof o.pages !== 'object') return null;
    for (const [k, l] of Object.entries(o.pages)) {
      const n = +k; if (!(n >= 1 && n <= 52) || !Array.isArray(l)) continue;
      const g = [];
      for (const s of l) {
        if (!s || !hex(s.c)) continue;
        if (s.t === 'tx') { if (num(s.x) && num(s.y) && num(s.s) && typeof s.v === 'string') g.push({ t: 'tx', c: s.c, s: s.s, x: s.x, y: s.y, v: s.v.slice(0, 2000), ...(num(s.l) && { l: s.l }), ...(num(s.r) && { r: s.r }) }); }
        else if (['pen', 'hl', 'ul'].includes(s.t) && num(s.w) && Array.isArray(s.p) && s.p.length % 3 === 0 && s.p.length && s.p.every(num)) g.push({ t: s.t, c: s.c, w: s.w, p: s.p });
      }
      if (g.length) r.set(n, g);
    }
    return r;
  };

  window.Ink = {
    FONT, LH, gap, load, flush, get, set, commit, dens, paint, stroke, box, rub, clean,
    ver: n => ver.get(n) || 0, on: f => subs.push(f), used: () => [...pages.keys()],
    undo: () => step(undo, redo, 1), redo: () => step(redo, undo, 2), peek: r => (r ? redo : undo).at(-1)?.[0],
    canUndo: () => undo.length > 0, canRedo: () => redo.length > 0,
    dump: () => ({ app: 'phonefree-workbook', v: 1, pages: Object.fromEntries(pages) }),
    replaceAll: m => { const all = new Set([...pages.keys(), ...m.keys()]); undo.length = redo.length = 0; for (const n of all) set(n, m.get(n) || []); flush(); },
  };
})();
