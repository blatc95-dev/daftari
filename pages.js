/* pages.js — page view for PDFs and notebooks: write anywhere on the page with the pencil */
window.PAGES_BUILD = 'daftari-v21';
(function () {
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ar = n => String(n).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[d]);
  const now = () => Date.now();
  const uid = () => Math.random().toString(36).slice(2, 10) + now().toString(36).slice(-4);
  const toast = m => window.App && App.toast(m);
  if (window.pdfjsLib) pdfjsLib.GlobalWorkerOptions.workerSrc = 'pdf.worker.min.js';

  const PEN = ['#0D0D0D', '#1E5BD6', '#E2462C', '#2E9E5B', '#8A5CF6'];
  // highlighter colours (with their meanings) come from Prefs; a stroke keeps the colour id in cid
  const hlColor = st => st.cid ? Prefs.hex(st.cid) : (Prefs.cid(st.c) ? Prefs.hex(st.c) : st.c);
  const hlCid = st => st.cid || Prefs.cid(st.c);
  const penSize = st => st.w * 1.15;
  const SIZES = { pen: [14, 24, 40], hl: [150, 220, 300] };
  const ERASER = [7, 15, 30]; // eraser radius on screen, px
  const TPL = { plain: 'فارغة', lined: 'مسطّرة', grid: 'مربعات', dots: 'منقّطة' };
  const W = 10000;

  const P = { meta: null, pdf: null, aspect: 1.414, aspects: {}, zoom: 1, tool: 'pen', pc: 0, hc: 0, ps: 1, hs: 1, docs: {}, upd: {}, undo: [], redo: [], unsub: [], finger: false, rendered: new Map(), cur: 0 };
  try { const s = JSON.parse(localStorage.getItem('maktaba.pages') || '{}'); Object.assign(P, { es: [0, 1, 2].includes(s.es) ? s.es : 1, pc: s.pc || 0, hc: typeof s.hc === 'string' ? s.hc : 'c' + ((s.hc || 0) + 1), ps: s.ps ?? 1, hs: s.hs ?? 1, finger: false, tool: s.tool || 'pen' }); } catch (e) { /* defaults */ }
  const saveTools = () => { try { localStorage.setItem('maktaba.pages', JSON.stringify({ es: P.es, pc: P.pc, hc: P.hc, ps: P.ps, hs: P.hs, finger: P.finger, tool: P.tool })); } catch (e) { /* ignore */ } };

  const el = {};
  function grab() { ['pager', 'pgScroll', 'pgList', 'pgTitle', 'pgPos', 'pgTools', 'pgColors', 'pgSizes', 'pgUndo', 'pgRedo', 'pgDrawer', 'pgDBody', 'pgBar'].forEach(id => { el[id] = document.getElementById(id); }); }

  // ---------- import ----------
  async function importPdf(file, onStatus) {
    if (!window.pdfjsLib) throw new Error('تعذر تحميل قارئ PDF');
    const buf = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: buf.slice(0), standardFontDataUrl: 'standard_fonts/', disableFontFace: true }).promise;
    const n = pdf.numPages;
    let title = file.name.replace(/\.pdf$/i, ''), author = '';
    try { const md = await pdf.getMetadata(); if (md.info && md.info.Title && md.info.Title.trim().length > 2) title = md.info.Title.trim(); if (md.info && md.info.Author) author = md.info.Author.trim(); } catch (e) { /* optional */ }
    const p1 = await pdf.getPage(1); const vp = p1.getViewport({ scale: 1 });
    const cover = await thumbData(p1, 220);
    const h = await crypto.subtle.digest('SHA-1', await file.slice(0, 2 * 1024 * 1024).arrayBuffer());
    const id = 'f' + Array.from(new Uint8Array(h)).slice(0, 7).map(x => x.toString(16).padStart(2, '0')).join('') + n.toString(36);
    pdf.destroy();
    return { meta: { type: 'book', id, fmt: 'pdf', title, author, cover, coverV: 2, aspect: +(vp.height / vp.width).toFixed(4), pages: Array.from({ length: n }, (_, i) => 'n' + i), inked: [], added: now(), opened: 0, pct: 0, size: file.size }, file };
  }
  async function thumbData(page, width) {
    const vp = page.getViewport({ scale: 1 }); const sc = width / vp.width; const v = page.getViewport({ scale: sc });
    const c = document.createElement('canvas'); c.width = Math.round(v.width); c.height = Math.round(v.height);
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, viewport: v }).promise;
    return c.toDataURL('image/jpeg', 0.72);
  }
  function newNotebook(title, tpl) { return { type: 'book', id: 'nb' + uid(), kind: 'nb', title, author: 'دفتر · ' + TPL[tpl], tpl, aspect: 1.414, pages: Array.from({ length: 3 }, () => 'p' + uid() + '.' + tpl), inked: [], added: now(), opened: 0, pct: 0 }; }

  // ---------- open / close ----------
  async function open(meta) {
    grab(); close(true);
    P.meta = meta; P.docs = {}; P.upd = {}; P.undo = []; P.redo = []; P.rendered = new Map(); P.pdf = null; P.aspects = {};
    P.aspect = meta.aspect || 1.414;
    el.pgTitle.textContent = meta.title;
    if (meta.fmt === 'pdf') {
      el.pgList.innerHTML = '<p class="pgwait">يجري فتح الملف…</p>';
      const buf = await Store.getPdf(meta, (i, n) => { el.pgList.innerHTML = `<p class="pgwait">أنزّل الملف من حسابك: ${ar(i)} من ${ar(n)}</p>`; });
      P.pdf = await pdfjsLib.getDocument({ data: buf, standardFontDataUrl: 'standard_fonts/', disableFontFace: true }).promise;
      if (meta.coverV !== 2) { try { meta.cover = await thumbData(await P.pdf.getPage(1), 220); meta.coverV = 2; } catch (e) { /* keep old cover */ } }
    }
    const ann = await Store.loadAnn(meta.id);
    P.ann = ann;
    layout();
    renderTools(); updUndo();
    const pi = ann.pos && typeof ann.pos.p === 'number' ? Math.min(ann.pos.p, meta.pages.length - 1) : 0;
    requestAnimationFrame(() => { scrollToPage(pi, ann.pos ? ann.pos.f || 0 : 0); observe(); });
    // index highlights on every inked page, not only the ones in view, so all of them reach the notes page
    setTimeout(() => { if (!P.meta) return; (P.meta.inked || []).forEach(k => { if (!P.docs[k] && P.meta.pages.includes(k)) loadInk(k); }); }, 1500);
    meta.opened = now(); App.saveMeta(meta);
  }
  function close(silent) {
    if (P.io) { P.io.disconnect(); P.io = null; }
    P.unsub.forEach(f => f()); P.unsub = [];
    if (P.meta && !silent) { savePos(true); Store.flushAll(); App.saveMeta(P.meta); }
    if (P.pdf) { try { P.pdf.destroy(); } catch (e) { /* ignore */ } P.pdf = null; }
    P.rendered.forEach(c => { c.width = 0; c.height = 0; }); P.rendered.clear();
    if (el.pgDrawer) el.pgDrawer.hidden = true;
  }

  // ---------- layout ----------
  const baseWidth = () => Math.min(el.pgScroll.clientWidth - 24, 1000);
  function pageW() { return Math.round(baseWidth() * P.zoom); }
  function tplOf(k) { const m = k.match(/\.(plain|lined|grid|dots)$/); return m ? m[1] : null; }
  function aspectOf(k) { return P.aspects[k] || P.aspect; }
  function layout() {
    const w = pageW();
    el.pgList.style.width = w + 'px';
    el.pgList.innerHTML = P.meta.pages.map((k, i) => {
      const t = tplOf(k);
      return `<div class="pg${t ? ' tpl-' + t : ''}" data-k="${esc(k)}" data-i="${i}" style="height:${Math.round(w * aspectOf(k))}px;--sp:${(w / 26).toFixed(2)}px"><svg class="pink" viewBox="0 0 ${W} ${Math.round(W * aspectOf(k))}" preserveAspectRatio="none"></svg><span class="pgn">${ar(i + 1)}</span></div>`;
    }).join('') + `<button class="pgadd" id="pgAddEnd">أضف صفحة في النهاية +</button>`;
    document.getElementById('pgAddEnd').onclick = () => addPage(P.meta.pages.length - 1);
    P.rendered.forEach(c => { c.width = 0; }); P.rendered.clear();
    el.pgList.querySelectorAll('.pg').forEach(pg => { const k = pg.dataset.k; if (P.docs[k]) drawPage(k); });
  }
  function observe() {
    if (P.io) P.io.disconnect();
    P.io = new IntersectionObserver(entries => {
      for (const e of entries) { const pg = e.target; if (e.isIntersecting) showPage(pg); else hidePage(pg); }
    }, { root: el.pgScroll, rootMargin: '900px 0px' });
    el.pgList.querySelectorAll('.pg').forEach(pg => P.io.observe(pg));
  }
  async function showPage(pg) {
    const k = pg.dataset.k;
    if (!P.docs[k]) loadInk(k);
    if (!P.pdf || !k.startsWith('n') || pg.querySelector('canvas')) return;
    const n = +k.slice(1) + 1; if (n > P.pdf.numPages) return;
    const c = document.createElement('canvas'); c.className = 'pdfc'; pg.prepend(c);
    try {
      const page = await P.pdf.getPage(n); const vp1 = page.getViewport({ scale: 1 });
      const asp = vp1.height / vp1.width;
      if (Math.abs(asp - aspectOf(k)) > 0.01) { P.aspects[k] = asp; pg.style.height = Math.round(pg.clientWidth * asp) + 'px'; pg.querySelector('.pink').setAttribute('viewBox', `0 0 ${W} ${Math.round(W * asp)}`); drawPage(k); }
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const vp = page.getViewport({ scale: pg.clientWidth * dpr / vp1.width });
      if (vp.width * vp.height > 16e6) return;
      c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      if (!c.isConnected) return;
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      P.rendered.set(k, c);
      backfillSnaps(k);
      if (P.rendered.size > 10) { const first = P.rendered.keys().next().value; const oc = P.rendered.get(first); if (oc && !isNear(oc.parentElement)) { oc.remove(); P.rendered.delete(first); } }
    } catch (e) { /* page render failed; leave blank */ }
  }
  function isNear(pg) { if (!pg) return false; const r = pg.getBoundingClientRect(), s = el.pgScroll.getBoundingClientRect(); return r.bottom > s.top - 1200 && r.top < s.bottom + 1200; }
  function hidePage(pg) { const c = pg.querySelector('canvas'); if (c) { c.width = 0; c.height = 0; c.remove(); P.rendered.delete(pg.dataset.k); } }

  // ---------- ink docs ----------
  async function loadInk(k) {
    P.docs[k] = { st: [] };
    const d = await Store.loadPage(P.meta.id, k);
    P.docs[k] = { st: (d.st || []).slice() }; P.upd[k] = d.upd || 0;
    drawPage(k); syncIndex(k);
    if (!k.startsWith('n') || P.rendered.has(k)) backfillSnaps(k);
    P.unsub.push(Store.watchDoc('k_' + P.meta.id + '_' + k, nd => { if ((nd.upd || 0) > (P.upd[k] || 0) && !P.drag) { P.docs[k] = { st: (nd.st || []).slice() }; P.upd[k] = nd.upd; drawPage(k); } }));
  }
  function savePageInk(k) {
    P.upd[k] = now(); Store.savePage(P.meta.id, k, { st: P.docs[k].st, upd: P.upd[k] });
    const has = P.docs[k].st.length > 0; const set = new Set(P.meta.inked || []);
    if (has !== set.has(k)) { if (has) set.add(k); else set.delete(k); P.meta.inked = Array.from(set); App.saveMeta(P.meta); }
    syncIndex(k);
  }
  // notes written on highlights are also listed in the book's annotation doc, for the notes page
  function topY(st) { let y = 1e9; for (let i = 1; i < (st.p || []).length; i += 3) y = Math.min(y, st.p[i]); return y < 1e9 ? Math.round(y) : undefined; }
  function syncIndex(k) {
    if (!P.ann) return;
    // every highlight shows in the notes page, with or without a written note
    const old = P.ann.pn || []; const oldTs = new Map(old.map(x => [x.id, x.ts]));
    const ids = new Set(P.docs[k].st.map(x => x.id));
    const notes = P.docs[k].st.filter(x => (x.t === 'hl' || x.note || x.tp) && !(x.part && ids.has(x.part))).map(x => ({ id: x.id, k, note: x.note || '', img: x.img || null, col: x.t === 'hl' ? hlColor(x) : x.c, cid: x.t === 'hl' ? hlCid(x) : '', tp: x.tp || undefined, g: x.g || undefined, ln: x.ln && x.ln.length ? x.ln : undefined, y: topY(x), ts: x.ts || oldTs.get(x.id) || now() }));
    const pn = old.filter(x => x.k !== k).concat(notes);
    if (JSON.stringify(pn) === JSON.stringify(old)) return;
    const before = JSON.stringify(numbers());
    P.ann.pn = pn; saveAnnDoc(800);
    // a highlight added or removed shifts the numbers on other pages too
    if (JSON.stringify(numbers()) !== before) Object.keys(P.docs).forEach(key => drawPage(key));
  }
  // every highlight is numbered 1, 2, 3… in the order it was made
  function numbers() { return App.numberMap(P.ann && P.ann.pn ? P.ann.pn : []); }
  function saveAnnDoc(ms) { Store.saveAnn(P.meta.id, { hl: P.ann.hl || [], pn: P.ann.pn || [], pos: P.ann.pos || null, pct: P.ann.pct || 0, upd: now() }, ms); }
  function patchStroke(k, id, patch) { P.docs[k].st = P.docs[k].st.map(x => x.id === id ? Object.assign({}, x, patch) : x); drawPage(k); savePageInk(k); }
  function bboxOf(st) { let x1 = 1e9, y1 = 1e9, x2 = -1e9, y2 = -1e9; for (let i = 0; i < st.p.length; i += 3) { x1 = Math.min(x1, st.p[i]); x2 = Math.max(x2, st.p[i]); y1 = Math.min(y1, st.p[i + 1]); y2 = Math.max(y2, st.p[i + 1]); } const h = st.w / 2; return [x1 - h, y1 - h, x2 + h, y2 + h]; }
  async function quoteFor(k, st) {
    if (!P.pdf || !k.startsWith('n')) return '';
    try {
      const page = await P.pdf.getPage(+k.slice(1) + 1); const vp = page.getViewport({ scale: 1 }); const sc = vp.width / W;
      const [bx1, by1, bx2, by2] = bboxOf(st).map(v => v * sc);
      const tc = await page.getTextContent(); const parts = [];
      for (const it of tc.items) {
        if (!it.str || !it.str.trim()) continue;
        const [vx, vy] = vp.convertToViewportPoint(it.transform[4], it.transform[5]);
        const h = it.height || Math.hypot(it.transform[2], it.transform[3]) || 10; const w = it.width || 0;
        const x1 = vx, x2 = vx + w, y1 = vy - h, y2 = vy;
        const ov = Math.min(y2, by2) - Math.max(y1, by1); if (ov < h * 0.4) continue;
        const ox1 = Math.max(x1, bx1), ox2 = Math.min(x2, bx2); if (ox2 <= ox1) continue;
        let str = it.str;
        if (w > 0 && (ox2 - ox1) / w < 0.97) {
          const n = str.length, rtl = it.dir === 'rtl' || /[\u0600-\u06FF]/.test(str);
          const a = rtl ? (x2 - ox2) / w : (ox1 - x1) / w, z = rtl ? (x2 - ox1) / w : (ox2 - x1) / w;
          let i0 = Math.floor(a * n), i1 = Math.ceil(z * n);
          while (i0 > 0 && !/\s/.test(str[i0 - 1])) i0--; while (i1 < n && !/\s/.test(str[i1])) i1++;
          str = str.slice(i0, i1);
        }
        parts.push({ str, y: y2, x: x2, rtl: it.dir === 'rtl' || /[\u0600-\u06FF]/.test(it.str) });
      }
      parts.sort((a, b) => Math.abs(a.y - b.y) > 3 ? a.y - b.y : (a.rtl ? b.x - a.x : a.x - b.x));
      return parts.map(p => p.str).join(' ').normalize('NFKC').replace(/\s+/g, ' ').trim().slice(0, 600);
    } catch (e) { return ''; }
  }
  // a picture of the highlighted passage: the page crop plus the ink drawn on it
  // highlight styles: band (marker), wave or straight line drawn along the stroke
  const LINE_W = 26, WAVE_W = 20, WAVE_A = 38, WAVE_L = 160;
  function wavePath(pts) {
    if (pts.length < 2) return Ink.linePath(pts);
    const out = []; let s = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy); if (!len) continue;
      const nx = -dy / len, ny = dx / len;
      for (let t = 0; t < len; t += 8) { const o = Math.sin((s + t) / WAVE_L * Math.PI * 2) * WAVE_A; out.push([a[0] + dx * t / len + nx * o, a[1] + dy * t / len + ny * o]); }
      s += len;
    }
    const L = pts[pts.length - 1]; out.push([L[0], L[1]]);
    return 'M' + out.map(q => Math.round(q[0]) + ',' + Math.round(q[1])).join('L');
  }
  function strokePathD(st, live) {
    const pts = Ink.toPoints(st.p);
    if (st.t === 'hl') return kOf(st) === 'wave' ? wavePath(pts) : Ink.linePath(pts);
    return Ink.penPath(pts, penSize(st), { simulate: Ink.simulated(st.p), live });
  }
  // a highlight's style: its own k (older strokes), else its colour's style
  const kOf = st => st.k || (st.t === 'hl' ? (s => s === 'mark' ? '' : s)(Prefs.style(hlCid(st))) : '');
  const hlWidth = st => kOf(st) === 'wave' ? WAVE_W : kOf(st) === 'line' ? LINE_W : st.w;
  const hlAlpha = st => kOf(st) ? 0.95 : 0.42;
  // a highlight with its parts (lines added with «أكمل التحديد», or left after erasing)
  function groupBox(k, st) {
    const bb = bboxOf(st).slice();
    for (const x of (P.docs[k] ? P.docs[k].st : [])) if (x.part === st.id) { const b = bboxOf(x); bb[0] = Math.min(bb[0], b[0]); bb[1] = Math.min(bb[1], b[1]); bb[2] = Math.max(bb[2], b[2]); bb[3] = Math.max(bb[3], b[3]); }
    return bb;
  }
  function snapCanvas(k, st) {
    const pg = el.pgList.querySelector(`.pg[data-k="${CSS.escape(k)}"]`); if (!pg) return null;
    const H = W * (pg.clientHeight / pg.clientWidth);
    const bb = groupBox(k, st);
    const x1 = Math.max(0, bb[0] - 260), x2 = Math.min(W, bb[2] + 260), y1 = Math.max(0, bb[1] - (kOf(st) ? 520 : 150)), y2 = Math.min(H, bb[3] + (kOf(st) ? 90 : 150)); // a line sits under its text: take the text above it
    const outW = Math.min(1100, Math.round((x2 - x1) / W * Math.max(pg.clientWidth, 380) * 1.6)); const s = outW / (x2 - x1); const outH = Math.round((y2 - y1) * s);
    if (outW < 10 || outH < 10) return null;
    const out = document.createElement('canvas'); out.width = outW; out.height = outH;
    const ctx = out.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, outW, outH);
    const c = pg.querySelector('canvas');
    if (c && c.width) { const cs = c.width / W; try { ctx.drawImage(c, x1 * cs, y1 * cs, (x2 - x1) * cs, (y2 - y1) * cs, 0, 0, outW, outH); } catch (e) { /* draw ink only */ } }
    else {
      const t = tplOf(k); const sp = W / 26;
      if (t && t !== 'plain') { ctx.save(); ctx.scale(s, s); ctx.translate(-x1, -y1); ctx.strokeStyle = t === 'dots' ? '#b9bfcc' : '#d3d9e6'; ctx.fillStyle = '#b9bfcc'; ctx.lineWidth = 10;
        for (let y = Math.floor(y1 / sp) * sp; y < y2; y += sp) { if (t === 'dots') { for (let x = Math.floor(x1 / sp) * sp; x < x2; x += sp) { ctx.beginPath(); ctx.arc(x, y, 14, 0, 7); ctx.fill(); } } else { ctx.beginPath(); ctx.moveTo(x1, y); ctx.lineTo(x2, y); ctx.stroke(); } }
        if (t === 'grid') for (let x = Math.floor(x1 / sp) * sp; x < x2; x += sp) { ctx.beginPath(); ctx.moveTo(x, y1); ctx.lineTo(x, y2); ctx.stroke(); }
        ctx.restore(); }
    }
    ctx.save(); ctx.scale(s, s); ctx.translate(-x1, -y1);
    const all = (P.docs[k] ? P.docs[k].st : []).slice().sort((a, b2) => (a.t === 'hl' ? 0 : 1) - (b2.t === 'hl' ? 0 : 1));
    for (const x of all) {
      const xb = bboxOf(x); if (xb[2] < x1 || xb[0] > x2 || xb[3] < y1 || xb[1] > y2) continue;
      const path = new Path2D(strokePathD(x));
      if (x.t === 'hl') { ctx.globalAlpha = hlAlpha(x); ctx.strokeStyle = hlColor(x); ctx.lineWidth = hlWidth(x); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke(path); ctx.globalAlpha = 1; }
      else { ctx.fillStyle = x.c; ctx.fill(path); }
    }
    ctx.restore();
    return trimSides(out);
  }
  // cut the empty page margins on both sides so the snapshot shows just the lines
  function trimSides(cv) {
    try {
      const { width: w, height: h } = cv; const d = cv.getContext('2d').getImageData(0, 0, w, h).data;
      let lo = w, hi = -1;
      for (let x = 0; x < w; x++) { for (let y = 0; y < h; y += 2) { const i = (y * w + x) * 4; if (d[i] < 225 || d[i + 1] < 225 || d[i + 2] < 225) { if (x < lo) lo = x; hi = x; break; } } }
      if (hi < 0) return cv;
      const pad = 18; lo = Math.max(0, lo - pad); hi = Math.min(w, hi + pad);
      const tw = hi - lo, f = Math.min(1, 900 / tw);
      const o = document.createElement('canvas'); o.width = Math.round(tw * f); o.height = Math.round(h * f);
      const c2 = o.getContext('2d'); c2.fillStyle = '#fff'; c2.fillRect(0, 0, o.width, o.height); c2.drawImage(cv, lo, 0, tw, h, 0, 0, o.width, o.height);
      return o;
    } catch (e) { return cv; }
  }
  async function saveSnap(canvas) {
    const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.8));
    const id = blob ? await Store.uploadBlob(blob, 'image/jpeg') : null;
    return id || canvas.toDataURL('image/jpeg', 0.7);
  }
  const imgSrc = v => !v ? '' : (/^data:image\/jpeg;base64,/.test(v) ? v : (/^[a-z0-9]{32}$/.test(v) ? '/_blob/' + v : ''));
  function openStrokeNote(k, id, x, y, fresh) {
    const st = P.docs[k] && P.docs[k].st.find(z => z.id === id); if (!st) return;
    const idx = P.meta.pages.indexOf(k);
    let snap = null;
    if (!st.img) snap = snapCanvas(k, st);
    const image = st.img ? imgSrc(st.img) : (snap ? snap.toDataURL('image/jpeg', 0.8) : '');
    const nm = st.t === 'hl' ? Prefs.name(hlCid(st)) : '';
    const nums = numbers(); const n = nums[id];
    const pn = P.ann && P.ann.pn ? P.ann.pn : [];
    const options = pn.filter(q => q.id !== id && nums[q.id]).sort((a, b) => nums[a.id] - nums[b.id] || (a.ts || 0) - (b.ts || 0)).map(q => ({ id: q.id, n: nums[q.id], label: 'صفحة ' + ar(P.meta.pages.indexOf(q.k) + 1) + (q.note ? ' · ' + q.note.slice(0, 50) : ''), short: 'صفحة ' + ar(P.meta.pages.indexOf(q.k) + 1), note: q.note, tp: q.tp }));
    const members = App.groupIndex(pn.some(q => q.id === id) ? pn : pn.concat([{ id, k, ts: st.ts }])).members(id).filter(z => z !== id);
    App.noteBox({ x, y, fresh, image, value: st.note, topic: st.tp, title: (n ? 'حاشية ' + ar(n) + ' · ' : '') + 'صفحة ' + ar(idx + 1) + (nm ? ' · ' + nm : ''),
      links: { value: members, options }, onGo: lid => { const q = (P.ann.pn || []).find(z => z.id === lid); if (q) { goToKey(q.k); setTimeout(() => flashMarker(lid), 600); } },
      onSave: (v, ex) => setStrokeNote(k, id, v, snap, ex), onDelete: () => setStrokeNote(k, id, ''),
      onMore: fresh && st.t === 'hl' ? () => { P.grp = { k, id, cid: hlCid(st), cont: true }; if (P.tool !== 'hl') { P.tool = 'hl'; renderTools(); } toast('ظلّل باقي الأسطر، ويرجع مربع الحاشية بعد ما توقف'); } : null });
  }
  async function setStrokeNote(k, id, v, snap, ex) {
    const old = P.docs[k].st.find(z => z.id === id) || {};
    const tp = ex ? (ex.topic || undefined) : old.tp;
    const pn = (P.ann && P.ann.pn ? P.ann.pn : []).filter(q => q.id !== id).concat([{ id, k, ts: old.ts || now(), g: old.g, ln: old.ln, note: old.note, tp: old.tp }]);
    const plan = App.planGroup(pn, id, v || undefined, tp, ex && ex.links ? ex.links : undefined);
    if (plan[id]) plan[id].q = undefined;
    if (plan[id] && !old.ts) plan[id].ts = now();
    const kOfId = Object.fromEntries(pn.map(q => [q.id, q.k]));
    const byPage = {}; Object.keys(plan).forEach(sid => { const pk = kOfId[sid]; if (pk) (byPage[pk] = byPage[pk] || {})[sid] = plan[sid]; });
    for (const [pk, patches] of Object.entries(byPage)) {
      const fix = list => list.map(x => patches[x.id] ? Object.assign({}, x, patches[x.id]) : x);
      if (P.docs[pk]) { P.docs[pk].st = fix(P.docs[pk].st); drawPage(pk); savePageInk(pk); }
      else {
        // a page not open now: change it in storage and in the index
        const d = await Store.loadPage(P.meta.id, pk); const up = now();
        Store.savePage(P.meta.id, pk, { st: fix(d.st || []), upd: up });
        P.ann.pn = (P.ann.pn || []).map(q => patches[q.id] ? Object.assign({}, q, patches[q.id]) : q); saveAnnDoc(300);
      }
    }
    Object.keys(P.docs).forEach(key => drawPage(key));
    if (!v && !tp) return;
    toast(tp && Prefs.topic(tp) ? 'حُفظت في الحواشي، ضمن «' + Prefs.topic(tp).name + '»' : 'حُفظت الملاحظة في الحواشي');
    const cur = P.docs[k].st.find(z => z.id === id); if (!cur || cur.img) return;
    const c = snap || snapCanvas(k, cur); if (!c) return;
    const img = await saveSnap(c); if (img) patchStroke(k, id, { img });
  }
  // a picture for each highlight, so it can be listed in the notes page even without a note
  const snapping = new Set();
  function queueSnap(k, id) {
    if (snapping.has(id)) return; snapping.add(id);
    setTimeout(async () => {
      try {
        const st = P.docs[k] && P.docs[k].st.find(z => z.id === id); if (!st || st.img) return;
        if (k.startsWith('n') && !P.rendered.has(k)) return;
        const c = snapCanvas(k, st); if (!c) return;
        const img = await saveSnap(c);
        const cur = P.docs[k] && P.docs[k].st.find(z => z.id === id);
        if (img && cur && !cur.img) { P.docs[k].st = P.docs[k].st.map(x => x.id === id ? Object.assign({}, x, { img }) : x); savePageInk(k); }
      } catch (e) { /* the highlight still works; it is listed without a picture */ }
      finally { snapping.delete(id); }
    }, 60);
  }
  function backfillSnaps(k) { const d = P.docs[k]; if (!d) return; d.st.filter(x => x.t === 'hl' && !x.img).slice(0, 12).forEach(x => queueSnap(k, x.id)); }
  function flashMarker(id) { const g = el.pgList.querySelector(`.nmk[data-n="${CSS.escape(id)}"]`); if (!g) return; g.classList.add('flash'); setTimeout(() => g.classList.remove('flash'), 1600); }
  function goToKey(k) { requestAnimationFrame(() => requestAnimationFrame(() => { const i = P.meta ? P.meta.pages.indexOf(k) : -1; if (i >= 0) scrollToPage(i, 0); })); }

  // ---------- drawing ----------
  function strokeSvg(st) {
    const idA = ` data-s="${esc(st.id)}"`;
    if (st.t === 'hl') return `<path${idA} d="${strokePathD(st)}" fill="none" stroke="${esc(hlColor(st))}" stroke-width="${hlWidth(st)}" stroke-linecap="round" stroke-linejoin="round" opacity="${hlAlpha(st)}"/>`;
    return `<path${idA} d="${strokePathD(st)}" fill="${esc(st.c)}"/>`;
  }
  // the stroke being drawn: one path element that is re-shaped each frame, never rebuilt
  function livePath(pg, st) {
    const svg = pg.querySelector('.pink'); let lp = svg.querySelector('#pgLive');
    if (!lp) { lp = document.createElementNS('http://www.w3.org/2000/svg', 'path'); lp.id = 'pgLive'; svg.appendChild(lp); }
    if (st.t === 'hl') { lp.setAttribute('fill', 'none'); lp.setAttribute('stroke', hlColor(st)); lp.setAttribute('stroke-width', kOf(st) ? LINE_W : st.w); lp.setAttribute('stroke-linecap', 'round'); lp.setAttribute('stroke-linejoin', 'round'); lp.setAttribute('opacity', kOf(st) ? '.9' : '.42'); }
    else { lp.setAttribute('fill', st.c); lp.removeAttribute('stroke'); lp.removeAttribute('opacity'); }
    lp.setAttribute('d', '');
    return lp;
  }
  function drawPage(k) {
    const pg = el.pgList.querySelector(`.pg[data-k="${CSS.escape(k)}"]`); if (!pg) return;
    const d = P.docs[k]; const svg = pg.querySelector('.pink');
    const hl = d.st.filter(s => s.t === 'hl'), pen = d.st.filter(s => s.t !== 'hl');
    const nums = numbers();
    const ids = new Set(d.st.map(s => s.id));
    const mk = d.st.filter(s => (s.t === 'hl' || s.note || s.tp) && !(s.part && ids.has(s.part))).map(s => {
      const bb = bboxOf(s); const x = Math.min(W - 140, bb[2] + 40), y = Math.max(140, bb[1] - 30);
      const n = nums[s.id]; const full = s.note || s.tp || s.g || (s.ln && s.ln.length);
      const label = n ? ar(n) : '•';
      return `<g class="nmk" data-n="${esc(s.id)}" transform="translate(${x},${y})"><circle r="${label.length > 1 ? 150 : 125}" fill="${full ? '#0D0D0D' : '#ffffff'}" stroke="#0D0D0D" stroke-width="18"/><text y="52" text-anchor="middle" font-size="150" font-weight="700" font-family="Thmanyah Sans, sans-serif" fill="${full ? '#ffffff' : '#0D0D0D'}">${label}</text></g>`;
    }).join('');
    svg.innerHTML = hl.map(s => strokeSvg(s)).join('') + pen.map(s => strokeSvg(s)).join('') + mk;
  }
  const canDraw = e => e.pointerType === 'pen' || e.pointerType === 'mouse' || (P.finger && e.pointerType === 'touch');
  function ptFrom(e, d) { return [Math.round((e.clientX - d.r.left) * d.u), Math.round((e.clientY - d.r.top) * d.u), Math.round((e.pointerType === 'pen' ? (e.pressure || 0.5) : 0.5) * 100)]; }
  let lastType = '';
  function onDown(e) {
    lastType = e.pointerType;
    const nm = e.target.closest('.nmk');
    if (nm) { e.preventDefault(); e.stopPropagation(); const pgm = nm.closest('.pg'); openStrokeNote(pgm.dataset.k, nm.dataset.n, e.clientX, e.clientY, false); return; }
    const pg = e.target.closest('.pg'); if (!pg || !canDraw(e) || e.button > 0) return;
    if (P.pinch) return;
    e.preventDefault();
    clearTimeout(P.noteT); // still drawing: hold the note box
    try { pg.setPointerCapture(e.pointerId); } catch (er) { /* ignore */ }
    const k = pg.dataset.k; if (!P.docs[k]) P.docs[k] = { st: [] };
    const r = pg.getBoundingClientRect(); const u = W / r.width;
    if (P.tool === 'erase') { P.drag = { erase: true, k, r, u, id: e.pointerId, before: P.docs[k].st.slice(), touched: new Set(), changed: false }; erCursor(e); eraseAt(e); return; }
    const t = P.tool === 'hl' ? 'hl' : 'pen';
    if (t === 'hl' && !Prefs.colors().some(c => c.id === P.hc)) P.hc = Prefs.colors()[0].id;
    const st = t === 'hl' ? Object.assign({ t, c: Prefs.hex(P.hc), cid: P.hc, w: SIZES.hl[P.hs], p: [] }, {}) : { t, c: PEN[P.pc], w: SIZES.pen[P.ps], p: [] };
    P.drag = { k, r, u, id: e.pointerId, st, pg, pts: [], sim: e.pointerType !== 'pen' };
    P.drag.lp = livePath(pg, st);
    addPts(e);
  }
  let raf = null;
  function addPts(e) {
    const d = P.drag; const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    for (const ev of (evs.length ? evs : [e])) { const q = ptFrom(ev, d); d.st.p.push(q[0], q[1], q[2]); d.pts.push([q[0], q[1], Math.max(0.05, q[2] / 100)]); }
    // predicted points hide the screen's lag; they are drawn but never saved
    const pr = e.getPredictedEvents ? e.getPredictedEvents() : [];
    d.pred = pr.slice(0, 2).map(ev => { const q = ptFrom(ev, d); return [q[0], q[1], d.pts.length ? d.pts[d.pts.length - 1][2] : 0.5]; });
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = null; if (!P.drag || P.drag.erase || !d.lp) return;
      const pts = d.pred && d.pred.length ? d.pts.concat(d.pred) : d.pts;
      d.lp.setAttribute('d', d.st.t === 'hl' ? Ink.linePath(pts) : Ink.penPath(pts, penSize(d.st), { simulate: d.sim, live: true }));
    });
  }
  function onMove(e) { const d = P.drag; if (!d || d.id !== e.pointerId) return; e.preventDefault(); if (d.erase) { erCursor(e); eraseAt(e); } else addPts(e); }
  function onUp(e) {
    const d = P.drag; if (!d || d.id !== e.pointerId) return; P.drag = null;
    if (d.erase) { erCursor(null); endErase(d); armNote(); return; }
    const live = d.pg.querySelector('#pgLive'); if (live) live.remove();
    if (d.st.p.length < 3) { armNote(); return; }
    const st = Object.assign({ id: uid(), ts: now() }, d.st); const k = d.k;
    if (st.t === 'hl') straighten(st);
    const apply = add => { if (add) P.docs[k].st = P.docs[k].st.concat([st]); else P.docs[k].st = P.docs[k].st.filter(x => x.id !== st.id); drawPage(k); savePageInk(k); };
    apply(true); pushOp({ u: () => apply(false), r: () => apply(true) });
    if (st.t === 'hl') {
      const g = P.grp, root = g && g.k === k && P.docs[k].st.find(z => z.id === g.id);
      if (root && (g.cont || g.cid === hlCid(st))) {
        // another line of the same highlight
        P.docs[k].st = P.docs[k].st.map(x => x.id === st.id ? Object.assign({}, x, { part: root.id, ts: root.ts, c: root.c, cid: root.cid }) : x.id === root.id ? (o => { delete o.img; return o; })(Object.assign({}, x)) : x);
        drawPage(k); savePageInk(k); queueSnap(k, root.id);
      } else { P.grp = { k, id: st.id, cid: hlCid(st) }; queueSnap(k, st.id); }
      P.grp.x = e.clientX; P.grp.y = e.clientY;
    }
    armNote();
  }
  // the note box opens two seconds after the last stroke, for the highlight being drawn
  function armNote() {
    clearTimeout(P.noteT); if (!P.grp) return;
    P.noteT = setTimeout(() => {
      const g = P.grp; P.grp = null; if (!g || document.body.dataset.view !== 'pages' || P.drag) return;
      if (App.autoNote()) openStrokeNote(g.k, g.id, g.x, g.y, true);
    }, 2000);
  }
  // a highlighter line drawn by hand comes out straight, and level when it is nearly level
  function straighten(st) {
    const p = st.p, n = p.length / 3; if (n < 3) return;
    const x0 = p[0], y0 = p[1], x1 = p[p.length - 3], y1 = p[p.length - 2];
    const L = Math.hypot(x1 - x0, y1 - y0); if (L < st.w * 1.5) return;
    let dev = 0, back = 0, prevX = x0; const dir = Math.sign(x1 - x0) || 1;
    for (let i = 0; i < p.length; i += 3) {
      const d = Math.abs((y1 - y0) * p[i] - (x1 - x0) * p[i + 1] + x1 * y0 - y1 * x0) / L; if (d > dev) dev = d;
      if ((p[i] - prevX) * dir < -st.w * 0.6) back++; prevX = p[i];
    }
    if (back > 1 || dev > Math.max(st.w * 0.75, L * 0.09)) return; // a scribble or a curve stays as drawn
    let ya = y0, yb = y1;
    if (Math.abs(y1 - y0) < L * 0.1) { let sy = 0; for (let i = 1; i < p.length; i += 3) sy += p[i]; ya = yb = Math.round(sy / n); }
    const pr = Math.round(p.filter((v, i) => i % 3 === 2).reduce((a, b) => a + b, 0) / n);
    st.p = [x0, ya, pr, Math.round((x0 + x1) / 2), Math.round((ya + yb) / 2), pr, x1, yb, pr];
  }
  function onTap(e) {
    if (lastType !== 'touch' || P.finger) return;
    const path = e.target.closest('path[data-s]'); if (!path) return;
    const pg = path.closest('.pg'); const st = P.docs[pg.dataset.k] && P.docs[pg.dataset.k].st.find(z => z.id === path.dataset.s);
    if (st && st.t === 'hl') { const doc = P.docs[pg.dataset.k]; const id = st.part && doc.st.some(z => z.id === st.part) ? st.part : st.id; openStrokeNote(pg.dataset.k, id, e.clientX, e.clientY, false); }
  }
  // the eraser wipes only what it touches: strokes are cut, and the parts left stay
  function eraseAt(e) {
    const d = P.drag; const doc = P.docs[d.k];
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    const R = ERASER[P.es] * d.u;
    let out = doc.st, any = false;
    for (const ev of (evs.length ? evs : [e])) {
      const [x, y] = ptFrom(ev, d);
      const next = [];
      for (const st of out) { const res = cutStroke(st, x, y, R); if (res === null) { next.push(st); continue; } any = true; d.touched.add(st.id); next.push(...res); }
      out = next;
    }
    if (!any) return;
    doc.st = out; d.changed = true; drawPage(d.k);
  }
  const halfW = st => st.t === 'hl' ? hlWidth(st) / 2 : penSize(st) / 2;
  // null when the eraser misses the stroke, else the pieces left (maybe none)
  function cutStroke(st, x, y, R) {
    const p = st.p, n = p.length / 3; if (!n) return null;
    const rr = R + halfW(st);
    let x1 = 1e9, y1 = 1e9, x2 = -1e9, y2 = -1e9;
    for (let i = 0; i < p.length; i += 3) { if (p[i] < x1) x1 = p[i]; if (p[i] > x2) x2 = p[i]; if (p[i + 1] < y1) y1 = p[i + 1]; if (p[i + 1] > y2) y2 = p[i + 1]; }
    if (x < x1 - rr || x > x2 + rr || y < y1 - rr || y > y2 + rr) return null;
    // fill in points along each segment so the cut lands where the eraser is
    const step = Math.max(8, Math.min(R / 2, 60));
    const q = [];
    for (let i = 0; i < n; i++) {
      const ax = p[i * 3], ay = p[i * 3 + 1], ap = p[i * 3 + 2];
      if (i > 0) {
        const bx = p[i * 3 - 3], by = p[i * 3 - 2], bp = p[i * 3 - 1];
        const L = Math.hypot(ax - bx, ay - by), m = Math.floor(L / step);
        for (let j = 1; j < m; j++) { const t = j / m; q.push([bx + (ax - bx) * t, by + (ay - by) * t, bp + (ap - bp) * t]); }
      }
      q.push([ax, ay, ap]);
    }
    const inside = q.map(v => Math.hypot(v[0] - x, v[1] - y) < rr);
    if (!inside.some(Boolean)) return null;
    // the runs of points the eraser did not touch
    const runs = []; let cur = [];
    q.forEach((v, i) => { if (inside[i]) { if (cur.length) runs.push(cur); cur = []; } else cur.push(v); });
    if (cur.length) runs.push(cur);
    const len = r => { let s = 0; for (let i = 1; i < r.length; i++) s += Math.hypot(r[i][0] - r[i - 1][0], r[i][1] - r[i - 1][1]); return s; };
    const keep = runs.filter(r => r.length >= 2 && len(r) > (st.t === 'hl' ? 40 : 6));
    if (!keep.length) return [];
    // the longest piece keeps the stroke's id, note and number; the others are its parts
    let big = 0; keep.forEach((r, i) => { if (len(r) > len(keep[big])) big = i; });
    const flat = r => r.flatMap(v => [Math.round(v[0]), Math.round(v[1]), Math.round(v[2])]);
    const root = st.part || st.id;
    return keep.map((r, i) => {
      if (i === big) { const o = Object.assign({}, st, { p: flat(r) }); delete o.img; return o; }
      const o = { id: uid(), t: st.t, c: st.c, w: st.w, p: flat(r), ts: st.ts };
      if (st.cid) o.cid = st.cid; if (st.k) o.k = st.k;
      if (st.t === 'hl') o.part = root;
      return o;
    });
  }
  function endErase(d) {
    if (!d.changed) return;
    const k = d.k, before = d.before, after = P.docs[k].st.slice();
    const set = list => { P.docs[k].st = list; drawPage(k); savePageInk(k); list.filter(x => x.t === 'hl' && !x.img && !x.part).forEach(x => queueSnap(k, x.id)); };
    set(after);
    pushOp({ u: () => set(before), r: () => set(after) });
  }
  // a ring that shows the eraser's size while erasing
  function erCursor(e) {
    let c = document.getElementById('pgEr');
    if (!e) { if (c) c.hidden = true; return; }
    if (!c) { c = document.createElement('div'); c.id = 'pgEr'; document.body.appendChild(c); }
    const r = ERASER[P.es]; c.hidden = false;
    c.style.cssText = `width:${r * 2}px;height:${r * 2}px;left:${e.clientX - r}px;top:${e.clientY - r}px`;
  }

  // ---------- undo ----------
  function pushOp(op) { P.undo.push(op); if (P.undo.length > 150) P.undo.shift(); P.redo = []; updUndo(); }
  function updUndo() { if (!el.pgUndo) return; el.pgUndo.disabled = !P.undo.length; el.pgRedo.disabled = !P.redo.length; }
  function undo() { const op = P.undo.pop(); if (!op) return; op.u(); P.redo.push(op); updUndo(); }
  function redo() { const op = P.redo.pop(); if (!op) return; op.r(); P.undo.push(op); updUndo(); }

  // ---------- palm rejection, pinch zoom, two-finger tap ----------
  let penDown = false, penAt = 0, two = null;
  const penRecent = () => penDown || now() - penAt < 500;
  function touchGuard(e) {
    for (const t of e.changedTouches) {
      if (t.touchType === 'stylus') { e.preventDefault(); return true; }
      if (penRecent() || (t.radiusX || 0) > 26) { e.preventDefault(); return true; }
    }
    return false;
  }
  function onTouchStart(e) {
    if (touchGuard(e)) return;
    if (e.touches.length === 2) {
      const [a, b] = e.touches; const s = el.pgScroll.getBoundingClientRect();
      two = { t: now(), d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), mx: (a.clientX + b.clientX) / 2 - s.left, my: (a.clientY + b.clientY) / 2 - s.top, sl: el.pgScroll.scrollLeft, st: el.pgScroll.scrollTop, moved: false, scale: 1 };
      if (P.drag) { const pg = P.drag.pg; P.drag = null; const l = pg && pg.querySelector('#pgLive'); if (l) l.remove(); }
    } else if (e.touches.length > 2) two = null;
    else if (P.finger && e.touches.length === 1) e.preventDefault();
  }
  function onTouchMove(e) {
    if (touchGuard(e)) return;
    if (two && e.touches.length === 2) {
      const [a, b] = e.touches; const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      const s = el.pgScroll.getBoundingClientRect(); const mx = (a.clientX + b.clientX) / 2 - s.left, my = (a.clientY + b.clientY) / 2 - s.top;
      if (Math.abs(d - two.d) > 14 || P.pinch) {
        e.preventDefault(); P.pinch = true; two.moved = true;
        two.scale = Math.max(0.5 / P.zoom, Math.min(3 / P.zoom, d / two.d));
        el.pgList.style.transformOrigin = `${two.mx + two.sl - el.pgList.offsetLeft}px ${two.my + two.st}px`;
        el.pgList.style.transform = `scale(${two.scale})`;
      } else if (P.finger) { e.preventDefault(); el.pgScroll.scrollTop = two.st - (my - two.my); el.pgScroll.scrollLeft = two.sl - (mx - two.mx); if (Math.hypot(mx - two.mx, my - two.my) > 8) two.moved = true; }
      else if (Math.hypot(mx - two.mx, my - two.my) > 8) two.moved = true;
    }
  }
  function onTouchEnd(e) {
    if (!two || e.touches.length) return;
    const t = two; two = null;
    if (P.pinch) { P.pinch = false; el.pgList.style.transform = ''; setZoom(P.zoom * t.scale, t.mx, t.my); return; }
    if (!t.moved && now() - t.t < 320 && !penRecent()) { undo(); toast('تراجعت'); }
  }
  function setZoom(z, mx, my) {
    z = Math.max(0.5, Math.min(3, z)); if (Math.abs(z - P.zoom) < 0.01) return;
    const sc = el.pgScroll; const oldW = el.pgList.offsetWidth;
    mx = mx == null ? sc.clientWidth / 2 : mx; my = my == null ? sc.clientHeight / 2 : my;
    const fx = (sc.scrollLeft + mx - el.pgList.offsetLeft) / oldW, fy = (sc.scrollTop + my) / el.pgList.offsetHeight;
    P.zoom = z; layout();
    requestAnimationFrame(() => { sc.scrollTop = fy * el.pgList.offsetHeight - my; sc.scrollLeft = fx * el.pgList.offsetWidth + el.pgList.offsetLeft - mx; observe(); });
  }

  // ---------- position ----------
  let posT = null;
  function currentIndex() {
    const sc = el.pgScroll; const mid = sc.scrollTop + sc.clientHeight * 0.35;
    const pgs = el.pgList.querySelectorAll('.pg'); let i = 0;
    for (const pg of pgs) { if (pg.offsetTop + pg.offsetHeight > mid) { i = +pg.dataset.i; break; } }
    return i;
  }
  function updPos() {
    if (!P.meta) return;
    const i = currentIndex(); P.cur = i; const n = P.meta.pages.length;
    el.pgPos.textContent = 'صفحة ' + ar(i + 1) + ' من ' + ar(n);
    el.pgBar.style.width = Math.round((i + 1) / n * 100) + '%';
    P.meta.pct = (i + 1) / n;
    clearTimeout(posT); posT = setTimeout(() => savePos(), 2500);
  }
  function savePos(final) {
    if (!P.meta || !P.ann) return;
    const pg = el.pgList.querySelector(`.pg[data-i="${P.cur}"]`); const f = pg ? Math.max(0, (el.pgScroll.scrollTop - pg.offsetTop) / pg.offsetHeight) : 0;
    P.ann.pos = { p: P.cur, f: +f.toFixed(3) }; P.ann.pct = P.meta.pct;
    saveAnnDoc(final ? 0 : 2000);
    if (!final) App.saveMetaSoon(P.meta);
  }
  function scrollToPage(i, f) { const pg = el.pgList.querySelector(`.pg[data-i="${i}"]`); if (pg) el.pgScroll.scrollTop = pg.offsetTop + (f || 0) * pg.offsetHeight - 8; updPos(); }

  // ---------- pages: add / delete ----------
  function addPage(after, tpl) {
    tpl = tpl || (P.meta.kind === 'nb' ? P.meta.tpl : 'plain') || 'plain';
    const k = 'p' + uid() + '.' + tpl; const pages = P.meta.pages.slice(); pages.splice(after + 1, 0, k);
    const old = P.meta.pages;
    const apply = list => { P.meta.pages = list; App.saveMeta(P.meta); const keep = el.pgScroll.scrollTop; layout(); observe(); el.pgScroll.scrollTop = keep; updPos(); };
    apply(pages); pushOp({ u: () => apply(old), r: () => apply(pages) });
    toast('أُضيفت صفحة بعد الصفحة ' + ar(after + 1));
  }
  async function deletePage(i) {
    const ok = await App.confirm('حذف الصفحة ' + ar(i + 1) + '؟', 'ستُحذف الصفحة وما كتبته فيها. تستطيع التراجع فوراً بزر التراجع.', 'احذف الصفحة', true);
    if (!ok) return;
    const old = P.meta.pages, pages = old.slice(); pages.splice(i, 1);
    const apply = list => { P.meta.pages = list; App.saveMeta(P.meta); const keep = el.pgScroll.scrollTop; layout(); observe(); el.pgScroll.scrollTop = keep; updPos(); };
    apply(pages); pushOp({ u: () => apply(old), r: () => apply(pages) });
  }

  // ---------- toolbar ----------
  function renderTools() {
    document.querySelectorAll('#pgTools [data-tool]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tool === P.tool));
    const isHl = P.tool === 'hl', isEr = P.tool === 'erase', si = isEr ? P.es : isHl ? P.hs : P.ps;
    if (isHl && !Prefs.colors().some(c => c.id === P.hc)) P.hc = Prefs.colors()[0].id;
    el.pgColors.innerHTML = isHl
      ? Prefs.colors().map(c => `<button class="sw" data-c="${esc(c.id)}" style="background:${c.hex}" aria-label="${esc(c.name)}" title="${esc(c.name)}" aria-pressed="${c.id === P.hc}">${window.swMark ? swMark(c.id) : ''}</button>`).join('')
      : PEN.map((c, i) => `<button class="sw" data-c="${i}" style="background:${c}" aria-label="لون القلم ${ar(i + 1)}" aria-pressed="${i === P.pc}"></button>`).join('');
    document.querySelectorAll('#pgTools [data-tool]').forEach(b => b.style.setProperty('--tipc', b.dataset.tool === 'hl' ? Prefs.hex(P.hc) : PEN[P.pc]));
    const cm = document.getElementById('pgMean');
    if (cm) { cm.hidden = !isHl; cm.innerHTML = `<i style="background:${Prefs.hex(P.hc)}"></i>${esc(Prefs.name(P.hc) || 'بدون معنى')}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10l5 5 5-5"/></svg>`; }
    el.pgSizes.innerHTML = [0, 1, 2].map(i => `<button class="sz${isEr ? ' er' : ''}" data-z="${i}" aria-label="${isEr ? 'حجم الممحاة' : 'سماكة'} ${ar(i + 1)}" aria-pressed="${i === si}"><i style="width:${(isEr ? [8, 13, 20] : [5, 8, 12])[i]}px;height:${(isEr ? [8, 13, 20] : [5, 8, 12])[i]}px"></i></button>`).join('');
    const hide = P.tool === 'erase';
    el.pgColors.style.display = hide ? 'none' : ''; el.pgSizes.style.display = (isHl && Prefs.style(P.hc) !== 'mark') ? 'none' : '';
  }

  // ---------- drawer: page thumbnails ----------
  function openPages() {
    const n = P.meta.pages.length; const inked = new Set(P.meta.inked || []);
    el.pgDBody.innerHTML = `<div class="pgacts"><button class="btn" id="pgAddHere">أضف صفحة بعد الحالية</button>
      <div class="setrow" style="border:0;padding:4px 0"><span>مربع الملاحظة بعد التظليل</span><div class="seg" id="pgAuto"><button data-a="on" aria-pressed="${App.autoNote()}">يفتح تلقائياً</button><button data-a="off" aria-pressed="${!App.autoNote()}">عند الطلب</button></div></div>
      <div class="tplpick sm" id="pgTpl">${Object.entries(TPL).map(([k, v]) => `<button data-t="${k}" aria-pressed="${(P.newTpl || (P.meta.tpl || 'plain')) === k}"><span class="tplpg tpl-${k}"></span><b>${v}</b></button>`).join('')}</div></div>
      <div class="thumbs">${P.meta.pages.map((k, i) => { const t = tplOf(k); return `<div class="th${i === P.cur ? ' cur' : ''}"><button class="thb" data-go="${i}" aria-label="الصفحة ${ar(i + 1)}"><span class="thp${t ? ' tpl-' + t : ''}" data-k="${esc(k)}" style="aspect-ratio:1/${aspectOf(k).toFixed(3)}"></span></button><span class="thl">${ar(i + 1)}${inked.has(k) ? '<i class="dot" style="background:var(--c2)"></i>' : ''}<button class="thx" data-del="${i}" aria-label="حذف الصفحة ${ar(i + 1)}">حذف</button></span></div>`; }).join('')}</div>`;
    el.pgDrawer.hidden = false;
    document.getElementById('pgAddHere').onclick = () => { addPage(P.cur, P.newTpl); el.pgDrawer.hidden = true; };
    document.getElementById('pgAuto').onclick = e => { const b = e.target.closest('[data-a]'); if (!b) return; App.setAutoNote(b.dataset.a); document.querySelectorAll('#pgAuto button').forEach(x => x.setAttribute('aria-pressed', x === b)); };
    document.getElementById('pgTpl').onclick = e => { const b = e.target.closest('[data-t]'); if (!b) return; P.newTpl = b.dataset.t; document.querySelectorAll('#pgTpl button').forEach(x => x.setAttribute('aria-pressed', x === b)); };
    const cur = el.pgDBody.querySelector('.th.cur'); if (cur) cur.scrollIntoView({ block: 'center' });
    if (P.pdf) {
      const io = new IntersectionObserver(async ents => {
        for (const en of ents) { if (!en.isIntersecting) continue; io.unobserve(en.target); const k = en.target.dataset.k; if (!k.startsWith('n')) continue; try { const pg = await P.pdf.getPage(+k.slice(1) + 1); const url = await thumbData(pg, 150); en.target.style.backgroundImage = `url(${url})`; } catch (er) { /* ignore */ } }
      }, { root: el.pgDBody, rootMargin: '300px' });
      el.pgDBody.querySelectorAll('.thp').forEach(t => io.observe(t));
    }
  }

  // ---------- wire up ----------
  function init() {
    grab();
    el.pgList.addEventListener('pointerdown', onDown);
    el.pgList.addEventListener('pointermove', onMove);
    el.pgList.addEventListener('click', onTap);
    el.pgList.addEventListener('pointerup', onUp); el.pgList.addEventListener('pointercancel', onUp);
    el.pager.addEventListener('pointerdown', e => { if (e.pointerType === 'pen') { penDown = true; penAt = now(); } }, true);
    el.pager.addEventListener('pointermove', e => { if (e.pointerType === 'pen') penAt = now(); }, true);
    const pu = e => { if (e.pointerType === 'pen') { penDown = false; penAt = now(); } };
    el.pager.addEventListener('pointerup', pu, true); el.pager.addEventListener('pointercancel', pu, true);
    el.pgScroll.addEventListener('touchstart', onTouchStart, { passive: false });
    el.pgScroll.addEventListener('touchmove', onTouchMove, { passive: false });
    el.pgScroll.addEventListener('touchend', onTouchEnd, { passive: true });
    let st = null; el.pgScroll.addEventListener('scroll', () => { if (st) return; st = setTimeout(() => { st = null; updPos(); }, 200); }, { passive: true });
    el.pgTools.addEventListener('click', e => {
      const t = e.target.closest('[data-tool]'); if (t) { P.tool = t.dataset.tool; saveTools(); renderTools(); return; }
      const c = e.target.closest('[data-c]'); if (c) { if (P.tool === 'hl') P.hc = c.dataset.c; else P.pc = +c.dataset.c; saveTools(); renderTools(); return; }
      const z = e.target.closest('[data-z]'); if (z) { if (P.tool === 'erase') P.es = +z.dataset.z; else if (P.tool === 'hl') P.hs = +z.dataset.z; else P.ps = +z.dataset.z; saveTools(); renderTools(); }
    });
    el.pgUndo.onclick = undo; el.pgRedo.onclick = redo;
    $('#pgBack').onclick = () => { location.hash = 'library'; };
    const pm = document.getElementById('pgMean');
    if (pm) pm.onclick = e => App.colorLegend(e.currentTarget, P.hc, id => { P.hc = id; saveTools(); renderTools(); });
    $('#pgZoomIn').onclick = () => setZoom(P.zoom * 1.25);
    $('#pgZoomOut').onclick = () => setZoom(P.zoom / 1.25);
    $('#pgPages').onclick = openPages;
    $('#pgDClose').onclick = () => { el.pgDrawer.hidden = true; };
    el.pgDBody.addEventListener('click', e => { const g = e.target.closest('[data-go]'); if (g) { el.pgDrawer.hidden = true; scrollToPage(+g.dataset.go, 0); return; } const d = e.target.closest('[data-del]'); if (d) { el.pgDrawer.hidden = true; deletePage(+d.dataset.del); } });
    if ($('#pgFinger')) $('#pgFinger').onclick = () => { P.finger = !P.finger; saveTools(); fingerUI(); toast(P.finger ? 'الإصبع يكتب الآن، وللتمرير استخدم إصبعين' : 'الإصبع للتمرير فقط، والقلم يكتب'); };
    fingerUI();
    let rz = null; window.addEventListener('resize', () => { if (document.body.dataset.view !== 'pages' || !P.meta) return; clearTimeout(rz); rz = setTimeout(() => { const i = P.cur; layout(); observe(); scrollToPage(i, 0); }, 200); });
  }
  function fingerUI() { const b = $('#pgFinger'); if (b) b.setAttribute('aria-pressed', P.finger); el.pgScroll.classList.toggle('fingerdraw', P.finger); }

  function refresh() { if (!P.meta || !el.pgList) return; renderTools(); el.pgList.querySelectorAll('.pg').forEach(pg => { if (P.docs[pg.dataset.k]) drawPage(pg.dataset.k); }); }
  window.Pages = { importPdf, newNotebook, open, close, init, refresh, TPL, goToKey };
})();
