/* app.js — دفتري: library, reader with margin ink, notes */
{
const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ar = n => String(n).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[d]);
const now = () => Date.now();
const uidGen = () => Math.random().toString(36).slice(2, 10) + now().toString(36).slice(-4);
const HL_NAMES = { 1: 'فكرة مهمة', 2: 'تعريف', 3: 'اعتراض أو سؤال' };
const HL_VARS = { 1: 'var(--c1)', 2: 'var(--c2)', 3: 'var(--c3)' };
const PEN_VARS = { 1: 'var(--ink)', 2: 'var(--c2)', 3: 'var(--c3)' };
const COVERS = [['#0D0D0D', '#FFFFFF'], ['#1E5BD6', '#FFFFFF'], ['#E2462C', '#FFFFFF'], ['#F3F1EC', '#0D0D0D'], ['#2F2E2A', '#F3F1EA'], ['#9A7400', '#FFFFFF'], ['#E9E4D8', '#0D0D0D']];

// ---------- settings ----------
const SET = Object.assign({ fs: 20, lh: 2, theme: 'auto', mside: 'left', autoNote: 'on', kmode: 'pages', kt: 'auto', kfont: 'thmanyah', kmargin: 'm' }, (() => { try { return JSON.parse(localStorage.getItem('maktaba.set') || '{}'); } catch (e) { return {}; } })());
function saveSet() { try { localStorage.setItem('maktaba.set', JSON.stringify(SET)); } catch (e) { /* storage unavailable */ } applySet(); }
function applySet() {
  document.documentElement.style.setProperty('--fs', SET.fs + 'px');
  document.documentElement.style.setProperty('--lh', SET.lh);
  if (SET.theme === 'auto') document.documentElement.removeAttribute('data-theme'); else document.documentElement.setAttribute('data-theme', SET.theme);
  document.body.classList.toggle('mside-right', SET.mside === 'right');
  const rd = document.getElementById('reader');
  if (rd) {
    if (SET.kt === 'auto') delete rd.dataset.kt; else rd.dataset.kt = SET.kt;
    rd.classList.toggle('paged', SET.kmode === 'pages');
    if (SET.kmode !== 'pages') rd.classList.remove('chrome-off');
    rd.style.setProperty('--serif', KFONTS[SET.kfont] || KFONTS.thmanyah);
    if ((SET.kfont === 'amiri' || SET.kfont === 'naskh') && !document.getElementById('gfonts')) {
      const l = document.createElement('link'); l.id = 'gfonts'; l.rel = 'stylesheet';
      l.href = 'https://fonts.googleapis.com/css2?family=Amiri:wght@400;700&family=Noto+Naskh+Arabic:wght@400;700&display=swap';
      l.onload = () => { if (document.fonts) document.fonts.ready.then(() => { if (typeof relayout === 'function') relayout(); }); };
      document.head.appendChild(l);
    }
  }
}
const KFONTS = { thmanyah: '"Thmanyah Serif Text","Thmanyah Sans",serif', amiri: '"Amiri","Thmanyah Serif Text",serif', naskh: '"Noto Naskh Arabic","Thmanyah Serif Text",serif', sans: '"Thmanyah Sans",Tahoma,sans-serif' };
applySet();

// ---------- state ----------
const S = { lib: [], filter: 'all', q: '', meta: null, book: null, ann: null, annUpd: 0, sec: 0, ink: {}, inkUpd: {}, tool: 'hl', color: 1, undo: [], redo: [], penSeen: false, unsub: [], nBook: 'all', nColor: 0, nq: '' };
const guideMeta = () => { const p = (() => { try { return JSON.parse(localStorage.getItem('maktaba.guide') || '{}'); } catch (e) { return {}; } })(); return Object.assign({ type: 'book', id: 'guide', title: Parse.GUIDE.title, author: Parse.GUIDE.author, builtin: true, secs: Parse.GUIDE.sections.map(s => [s.t, s.b.length]), pct: 0, opened: 0, added: 0 }, p); };

// ---------- ui helpers ----------
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2600); }
Store.onError = toast;
function modal(html, onReady) {
  const m = $('#modal'), box = $('#mbox'); box.innerHTML = html; m.hidden = false;
  return new Promise(res => {
    const close = v => { m.hidden = true; box.innerHTML = ''; res(v); };
    m.onclick = e => { if (e.target === m) close(null); };
    box.querySelectorAll('[data-r]').forEach(b => b.onclick = () => close(b.dataset.r === 'ok' ? (onReady ? onReady(box) : true) : b.dataset.r === 'no' ? null : b.dataset.r));
    const f = box.querySelector('input,button.btn'); if (f) setTimeout(() => f.focus(), 30);
  });
}
const confirmBox = (title, body, okText, danger) => modal(`<h3>${esc(title)}</h3><p>${esc(body)}</p><div class="row"><button class="btn ghost" data-r="no">إلغاء</button><button class="btn ${danger ? 'danger' : ''}" data-r="ok">${esc(okText)}</button></div>`);
function coverHTML(m) {
  let h = 0; for (const ch of (m.id || m.title)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const [bg, fg] = m.builtin ? ['#F3F1EC', '#0D0D0D'] : COVERS[h % COVERS.length];
  if (m.cover && /^data:image\/(jpeg|png);base64,/.test(m.cover)) return `<div class="cover img"><img src="${m.cover}" alt=""></div>`;
  if (m.kind === 'nb') return `<div class="cover tpl-${esc(m.tpl || 'lined')}" style="background-color:${bg};color:${fg};--sp:9px"><span class="ct">${esc(m.title)}</span><span class="ca">دفتر</span></div>`;
  return `<div class="cover" style="background:${bg};color:${fg}"><span class="ct">${esc(m.title)}</span><span class="ca">${esc(m.author || '')}</span></div>`;
}
const pctText = p => p >= 0.98 ? 'أنهيته' : (p > 0 ? ar(Math.max(1, Math.round(p * 100))) + '٪' : 'لم يبدأ');

// ---------- routing ----------
function route() {
  const v = (location.hash || '#library').slice(1);
  if ((v === 'read' && !S.book) || (v === 'pages' && !S.pagesOpen)) { location.replace('#library'); return; }
  if (v !== 'read' && document.body.dataset.view === 'read') closeReader();
  if (v !== 'pages' && document.body.dataset.view === 'pages') { Pages.close(); S.pagesOpen = false; }
  document.body.dataset.view = ['library', 'notes', 'read', 'pages'].includes(v) ? v : 'library';
  $('#reader').hidden = v !== 'read';
  $('#pager').hidden = v !== 'pages';
  $$('.tab[data-v]').forEach(t => { if (t.dataset.v === document.body.dataset.view) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current'); });
  if (v === 'notes') renderNotes();
  if (v === 'library') renderLibrary();
}
window.addEventListener('hashchange', route);

// ---------- sync badge ----------
function syncBadge(m) {
  const el = $('#sync'); el.classList.toggle('on', m === 'cloud'); el.classList.toggle('local', m === 'local');
  el.querySelector('b').textContent = m === 'cloud' ? 'متزامن مع حسابك' : m === 'local' ? (Store.canSync ? 'على هذا الجهاز فقط · سجّل دخولك' : 'محفوظ على هذا الجهاز فقط') : 'يجري الاتصال…';
}
Store.onMode(syncBadge);
Store.onInfo = toast;
$('#sync').addEventListener('click', () => { if (Store.canSync) accountBox(); });
$('#sync').addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && Store.canSync) { e.preventDefault(); accountBox(); } });
function accountBox() {
  const m = $('#modal'), box = $('#mbox');
  const close = () => { m.hidden = true; box.innerHTML = ''; };
  m.onclick = e => { if (e.target === m) close(); };
  m.hidden = false;
  if (Store.user) {
    box.innerHTML = `<h3>حسابك</h3><p>${esc(Store.user.email || '')}</p><p>كتبك وتظليلاتك وكتابتك بالقلم تتزامن بين كل الأجهزة اللي تسجّل فيها دخولك بهذا الحساب.</p>
      <div class="row"><button class="btn ghost" data-a="out">تسجيل الخروج</button><button class="btn" data-a="close">تمام</button></div>`;
    box.querySelector('[data-a="close"]').onclick = close;
    box.querySelector('[data-a="out"]').onclick = async () => { const ok = await confirmBox('تسجيل الخروج', 'كتبك تبقى في حسابك، وتقدر تسجّل دخولك مرة ثانية متى ما بغيت.', 'سجّل خروجي'); if (ok) { toast('أسجّل خروجك…'); await Store.signOut(); } };
    return;
  }
  box.innerHTML = `<h3>سجّل دخولك للمزامنة</h3>
    <p>سجّل بنفس الحساب في كل أجهزتك عشان تلقى نفس الكتب والتظليلات والملاحظات. الكتب اللي على هذا الجهاز ترتفع لحسابك تلقائياً.</p>
    <form id="authF" class="authf" novalidate>
      <label>الإيميل<input type="email" name="email" autocomplete="username" inputmode="email" dir="ltr" required></label>
      <label>كلمة المرور<input type="password" name="password" autocomplete="current-password" dir="ltr" minlength="8" required></label>
      <p class="authmsg" role="status" aria-live="polite"></p>
      <div class="row"><button type="button" class="btn ghost" data-a="up">حساب جديد</button><button type="submit" class="btn">دخول</button></div>
    </form>`;
  const f = box.querySelector('#authF'), msg = box.querySelector('.authmsg');
  const vals = () => ({ email: f.email.value.trim(), password: f.password.value });
  const busy = on => box.querySelectorAll('button').forEach(b => { b.disabled = on; });
  const say = (t, ok) => { msg.textContent = t; msg.classList.toggle('ok', !!ok); };
  setTimeout(() => f.email.focus(), 30);
  f.onsubmit = async e => {
    e.preventDefault(); const v = vals();
    if (!v.email || !v.password) return say('اكتب الإيميل وكلمة المرور');
    busy(true); say('أسجّل دخولك…', true);
    try { await Store.signIn(v.email, v.password); say('تم، أحمّل مكتبتك…', true); }
    catch (err) { say(err.message); busy(false); }
  };
  box.querySelector('[data-a="up"]').onclick = async () => {
    const v = vals();
    if (!v.email || !v.password) return say('اكتب إيميلك وكلمة مرور جديدة (٨ أحرف على الأقل)، وبعدين اضغط «حساب جديد»');
    if (v.password.length < 8) return say('كلمة المرور قصيرة، خلّها ٨ أحرف على الأقل');
    busy(true); say('أنشئ حسابك…', true);
    try {
      const signedIn = await Store.signUp(v.email, v.password);
      if (signedIn) say('تم إنشاء حسابك، أحمّل مكتبتك…', true);
      else { say('أرسلت لك رابط تأكيد على إيميلك. افتحه، وبعدين ارجع هنا واضغط «دخول».', true); busy(false); }
    } catch (err) { say(err.message); busy(false); }
  };
}

// ================= LIBRARY =================
function allBooks() { return [...S.lib.filter(b => b && b.id), guideMeta()]; }
function renderLibrary() {
  const books = allBooks();
  const recent = books.filter(b => b.opened).sort((a, b) => b.opened - a.opened)[0] || guideMeta();
  const sec = recent.secs && recent.secs[recent.sec || 0] ? recent.secs[recent.sec || 0][0] : '';
  $('#continue').innerHTML = `<span class="lbl">${recent.opened ? 'أكمل القراءة' : 'ابدأ من هنا'}</span>
    <div class="crow"><div style="width:112px;flex:none">${coverHTML(recent)}</div>
    <div class="cinfo"><h3>${esc(recent.title)}</h3><span class="sub">${esc(sec)}</span>
    <div class="meta"><div class="prog"><i style="width:${Math.round((recent.pct || 0) * 100)}%"></i></div><span>${pctText(recent.pct || 0)}</span></div></div></div>
    <div class="lastnote" id="lastnote" hidden></div>
    <button class="btn wide" id="contBtn">${recent.opened ? 'تابع من حيث توقفت' : 'افتح الدليل'}</button>`;
  $('#contBtn').onclick = () => openBook(recent);
  Store.loadAnn(recent.id).then(a => { const h = (a.hl || []).slice().sort((x, y) => (y.ts || 0) - (x.ts || 0))[0]; const el = $('#lastnote'); if (h && el) { el.hidden = false; el.innerHTML = `<small>آخر ما ظللته</small>${esc(h.note || h.text)}`; } });

  const q = S.q.trim();
  let list = books.filter(b => S.filter === 'all' || (S.filter === 'reading' ? (b.pct > 0 && b.pct < 0.98) : b.pct >= 0.98));
  if (q) list = list.filter(b => (b.title + ' ' + (b.author || '')).includes(q));
  list.sort((a, b) => (b.opened || b.added || 0) - (a.opened || a.added || 0));
  const busy = S.busy ? `<div class="busy">${esc(S.busy)}</div>` : '';
  $('#books').innerHTML = busy + list.map(b => `<div class="book" data-id="${esc(b.id)}">
      <button class="open" data-open="${esc(b.id)}" aria-label="افتح ${esc(b.title)}">${coverHTML(b)}<span class="bt">${esc(b.title)}</span></button>
      <span class="bp"><span class="prog"><i style="width:${Math.round((b.pct || 0) * 100)}%"></i></span>${pctText(b.pct || 0)}${b.builtin ? '' : `<button class="more" data-more="${esc(b.id)}" aria-label="خيارات ${esc(b.title)}"><svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg></button>`}</span>
    </div>`).join('') + `<button class="add" id="addBtn"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>استيراد كتاب<small>PDF · ePub · نص</small></button><button class="add nb" id="nbBtn"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 3h11a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6z"/><path d="M6 3v18M10 8h5M10 12h5"/></svg>دفتر جديد<small>صفحات فارغة للكتابة</small></button>` + (list.length ? '' : (q || S.filter !== 'all' ? '<p class="empty">لا كتب تطابق هذا البحث.</p>' : ''));
  $('#addBtn').onclick = () => $('#file').click();
  $('#nbBtn').onclick = newNotebook;
}
$('#books').addEventListener('click', e => {
  const o = e.target.closest('[data-open]'); if (o) { const m = allBooks().find(b => b.id === o.dataset.open); if (m) openBook(m); return; }
  const mo = e.target.closest('[data-more]'); if (mo) bookMenu(allBooks().find(b => b.id === mo.dataset.more));
});
$('#filters').addEventListener('click', e => { const c = e.target.closest('.chip'); if (!c) return; S.filter = c.dataset.f; $$('#filters .chip').forEach(x => x.setAttribute('aria-pressed', x === c)); renderLibrary(); });
$('#q').addEventListener('input', e => { S.q = e.target.value; renderLibrary(); });

async function bookMenu(m) {
  if (!m) return;
  const r = await modal(`<h3>${esc(m.title)}</h3>
    <label>العنوان<input id="mt" value="${esc(m.title)}"></label>
    <label>المؤلف<input id="ma" value="${esc(m.author || '')}"></label>
    <div class="row"><button class="btn danger" data-r="del">حذف الكتاب</button><span style="flex:1"></span><button class="btn ghost" data-r="no">إلغاء</button><button class="btn" data-r="ok">حفظ</button></div>`,
    box => ({ t: box.querySelector('#mt').value.trim(), a: box.querySelector('#ma').value.trim() }));
  if (r === 'del') {
    const ok = await confirmBox('حذف الكتاب؟', 'سيُحذف الكتاب وكل ما ظللته وكتبته فيه من كل أجهزتك، ولا يمكن التراجع عن ذلك.', 'احذف نهائياً', true);
    if (!ok) return;
    if (m.pages) { await Store.deleteDocs(['b_' + m.id, 'a_' + m.id].concat(m.pages.map(k => 'k_' + m.id + '_' + k)), m.assets || []); await Store.idelBook(m.id); await Store.removeLocalMeta(m.id); }
    else await Store.deleteBook(m, (m.secs || []).length);
    S.lib = S.lib.filter(b => b.id !== m.id); renderLibrary(); toast('حُذف الكتاب');
    return;
  }
  if (r && r.t) { m.title = r.t; m.author = r.a; await Store.saveMeta(m); renderLibrary(); }
}

// ---------- import ----------
$('#file').addEventListener('change', async e => {
  const files = Array.from(e.target.files || []); e.target.value = '';
  for (const f of files) {
    S.busy = 'أستورد «' + f.name + '»…'; renderLibrary();
    try {
      if (/\.pdf$/i.test(f.name) || f.type === 'application/pdf') { await importPdf(f); continue; }
      const book = await Parse.parseFile(f);
      const id = await Parse.hashBook(book);
      if (S.lib.some(b => b.id === id)) { toast('«' + book.title + '» موجود في مكتبتك'); continue; }
      S.busy = 'أحفظ «' + book.title + '» في حسابك…'; renderLibrary();
      let asset = null;
      try { asset = await Store.putContent(id, book); } catch (err) { toast('حُفظ الكتاب على هذا الجهاز فقط: ' + ((err && err.code === 'too_large') ? 'حجمه كبير' : 'تعذر رفعه الآن')); }
      const meta = { type: 'book', id, title: book.title, author: book.author || '', dir: book.dir, asset, fmt: (f.name.split('.').pop() || '').toLowerCase(), secs: book.sections.map(s => [s.t, s.b.length]), blocks: book.sections.reduce((n, s) => n + s.b.length, 0), added: now(), opened: 0, pct: 0, sec: 0 };
      await Store.saveMeta(meta);
      if (!S.lib.some(b => b.id === id)) S.lib.push(meta);
      toast('أُضيف «' + book.title + '»');
    } catch (err) { toast((err && err.message) || 'تعذر استيراد الملف'); }
  }
  S.busy = null; renderLibrary();
});

async function importPdf(f) {
  const { meta } = await Pages.importPdf(f);
  if (S.lib.some(b => b.id === meta.id)) { toast('«' + meta.title + '» موجود في مكتبتك'); return; }
  S.busy = 'أحفظ «' + meta.title + '» في حسابك…'; renderLibrary();
  try { meta.assets = await Store.putPdf(meta.id, f, (i, n) => { if (n > 1) { S.busy = 'أرفع «' + meta.title + '»: الجزء ' + ar(i) + ' من ' + ar(n); renderLibrary(); } }); }
  catch (err) { meta.assets = null; toast('حُفظ الملف على هذا الجهاز فقط، لأني لم أستطع رفعه إلى حسابك الآن'); }
  await Store.saveMeta(meta);
  if (!S.lib.some(b => b.id === meta.id)) S.lib.push(meta);
  toast('أُضيف «' + meta.title + '»، ' + ar(meta.pages.length) + ' صفحة');
}
async function newNotebook() {
  const tpls = Pages.TPL;
  const r = await modal(`<h3>دفتر جديد</h3><label>اسم الدفتر<input id="nbt" placeholder="مثلاً: ملخص نظام المعاملات المدنية"></label>
    <div style="display:flex;flex-direction:column;gap:6px;font-size:14px">الصفحات<div class="seg" id="nbs">${Object.entries(tpls).map(([k, v], i) => `<button type="button" data-t="${k}" aria-pressed="${k === 'lined'}">${v}</button>`).join('')}</div></div>
    <div class="row"><button class="btn ghost" data-r="no">إلغاء</button><button class="btn" data-r="ok">أنشئ الدفتر</button></div>`,
    box => ({ t: box.querySelector('#nbt').value.trim() || 'دفتر جديد', tpl: (box.querySelector('#nbs [aria-pressed=true]') || {}).dataset?.t || 'lined' }));
  if (!r) return;
  const meta = Pages.newNotebook(r.t, r.tpl);
  await Store.saveMeta(meta); S.lib.push(meta); renderLibrary(); openBook(meta);
}
document.addEventListener('click', e => { const b = e.target.closest('#nbs [data-t]'); if (b) document.querySelectorAll('#nbs button').forEach(x => x.setAttribute('aria-pressed', x === b)); });

// ================= READER =================
const text = $('#text'), margin = $('#margin'), inkSvg = $('#ink'), scroller = $('#rscroll'), pop = $('#pop');
async function openBook(meta) {
  if (meta.fmt === 'pdf' || meta.kind === 'nb') {
    S.pagesOpen = true; location.hash = 'pages';
    try { await Pages.open(meta); } catch (err) { toast((err && err.message) || 'تعذر فتح الملف'); location.hash = 'library'; }
    return;
  }
  try {
    S.meta = meta;
    S.book = meta.builtin ? Parse.GUIDE : await Store.getContent(meta);
    S.ann = await Store.loadAnn(meta.id); S.ann.hl = S.ann.hl || []; S.annUpd = S.ann.upd || 0;
    S.undo = []; S.redo = []; S.ink = {}; S.inkUpd = {};
    S.unsub.forEach(f => f()); S.unsub = [];
    S.unsub.push(Store.watchDoc('a_' + meta.id, d => { if ((d.upd || 0) > S.annUpd && !S.drag) { S.ann.hl = d.hl || []; S.annUpd = d.upd; rerenderBlocks(); } }));
    $('#rBook').textContent = S.book.title;
    location.hash = 'read';
    const pos = S.ann.pos || { s: meta.sec || 0, b: 0 };
    setChrome(true); clearTimeout(chromeT); chromeT = setTimeout(() => setChrome(false), 2600);
    await renderSection(Math.min(pos.s || 0, S.book.sections.length - 1), pos.b || 0);
    meta.opened = now(); saveMetaSoon();
    updUndo();
  } catch (err) { toast((err && err.message) || 'تعذر فتح الكتاب'); }
}
function closeReader() { flushPos(); Store.flushAll(); saveMetaSoon(true); hidePop(); $('#drawer').hidden = true; $('#sheet').hidden = true; S.unsub.forEach(f => f()); S.unsub = []; }
$('#rBack').onclick = () => { location.hash = 'library'; };

let metaT = null;
function saveMetaSoon(nowFlag) {
  const m = S.meta; if (!m) return;
  clearTimeout(metaT);
  const go = () => { if (m.builtin) { try { localStorage.setItem('maktaba.guide', JSON.stringify({ pct: m.pct, opened: m.opened, sec: m.sec })); } catch (e) { /* ignore */ } } else Store.saveMeta(m); };
  if (nowFlag) go(); else metaT = setTimeout(go, 4000);
}

function blockTag(k) { return k === 'h' ? 'h2' : k === 'q' ? 'blockquote' : 'p'; }
function noteNumbers() { const map = {}; let n = 0; S.ann.hl.filter(h => h.s === S.sec && h.note).sort((a, b) => a.b2 - b.b2 || a.o2 - b.o2).forEach(h => { map[h.id] = ++n; }); return map; }
function blockInner(i, nums, live) {
  const s = S.book.sections[S.sec].b[i][1];
  const hls = S.ann.hl.filter(h => h.s === S.sec && h.b1 <= i && h.b2 >= i);
  if (live && live.b1 <= i && live.b2 >= i) hls.push(live);
  let html = '';
  if (!hls.length) html = esc(s);
  else {
    const cuts = new Set([0, s.length]);
    const rng = hls.map(h => ({ h, a: h.b1 === i ? h.o1 : 0, z: h.b2 === i ? h.o2 : s.length }));
    rng.forEach(r => { cuts.add(Math.max(0, Math.min(s.length, r.a))); cuts.add(Math.max(0, Math.min(s.length, r.z))); });
    const pts = Array.from(cuts).sort((a, b) => a - b);
    for (let j = 0; j < pts.length - 1; j++) {
      const a = pts[j], z = pts[j + 1]; if (a === z) continue;
      const seg = esc(s.slice(a, z));
      const cover = rng.filter(r => r.a <= a && r.z >= z);
      if (!cover.length) { html += seg; continue; }
      const top = cover[cover.length - 1].h;
      html += `<mark class="k${top.c}${top.u ? ' u' : ''}${top === live ? ' live' : ''}" data-h="${esc(top.id)}">${seg}</mark>`;
      const ends = cover.filter(r => r.h.note && r.h.b2 === i && r.z === z && nums[r.h.id]);
      ends.forEach(r => { html += `<sup class="nb" data-h="${esc(r.h.id)}">${ar(nums[r.h.id])}</sup>`; });
    }
  }
  const ink = S.ink[S.sec];
  if (ink && ink.st.some(st => st.a === i)) html += `<button class="inkdot" data-ink="${i}" aria-label="ما كتبته في الهامش هنا" contenteditable="false"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 20l1-4L16 5l3 3L8 19z"/></svg></button>`;
  return html;
}
async function renderSection(s, toBlock) {
  S.sec = s; hidePop();
  const sec = S.book.sections[s];
  text.dir = S.book.dir || 'rtl';
  if (!S.ink[s]) { S.ink[s] = await Store.loadInk(S.meta.id, s); S.ink[s].st = S.ink[s].st || []; S.inkUpd[s] = S.ink[s].upd || 0; S.unsub.push(Store.watchDoc('i_' + S.meta.id + '_' + s, d => { if ((d.upd || 0) > (S.inkUpd[s] || 0) && !S.drag) { S.ink[s] = d; S.ink[s].st = d.st || []; S.inkUpd[s] = d.upd; if (S.sec === s) { drawInk(); rerenderBlocks(); } } })); }
  const nums = noteNumbers();
  const total = S.book.sections.length;
  text.innerHTML = `<div class="chap">${esc(sec.t)} · ${ar(s + 1)} من ${ar(total)}</div>` +
    sec.b.map((bl, i) => `<${blockTag(bl[0])} class="b" data-b="${i}">${blockInner(i, nums)}</${blockTag(bl[0])}>`).join('') +
    (s < total - 1 ? `<div class="nextc"><button class="btn" id="nextc">التالي: ${esc(S.book.sections[s + 1].t)}</button></div>` : `<div class="nextc"><span style="color:var(--muted);font-family:var(--sans);font-size:14px">نهاية الكتاب</span></div>`);
  const nb = $('#nextc'); if (nb) nb.onclick = () => renderSection(s + 1, 0);
  $('#rSec').textContent = sec.t;
  $('#prevSec').disabled = s === 0; $('#nextSec').disabled = s >= total - 1;
  requestAnimationFrame(() => {
    if (paged()) {
      layoutPages();
      const el = typeof toBlock === 'number' && toBlock ? text.querySelector(`[data-b="${toBlock}"]`) : null;
      goPage(toBlock === 'last' ? S.pgs - 1 : (el ? blockPage(el, false) : 0));
      return;
    }
    const el = typeof toBlock === 'number' && toBlock ? text.querySelector(`[data-b="${toBlock}"]`) : null;
    scroller.scrollTop = el ? el.offsetTop - 20 : 0;
    drawInk(); updatePos();
  });
}

// ================= KINDLE-STYLE PAGES =================
const paged = () => SET.kmode === 'pages';
const isRtl = () => (text.dir || 'rtl') === 'rtl';
function layoutPages() {
  const W = scroller.clientWidth, H = scroller.clientHeight;
  const maxLine = { n: 860, m: 700, w: 560 }[SET.kmargin] || 700;
  const P = Math.max(22, Math.round((W - maxLine) / 2));
  text.style.cssText = `height:${H}px;padding:58px ${P}px 66px;column-width:${W - 2 * P}px;column-gap:${2 * P}px;column-fill:auto;overflow:hidden`;
  S.pgs = Math.max(1, Math.round(text.scrollWidth / text.clientWidth));
}
function goPage(i) {
  S.pgs = Math.max(1, Math.round(text.scrollWidth / text.clientWidth));
  S.pg = Math.max(0, Math.min(S.pgs - 1, i));
  text.scrollLeft = (isRtl() ? -1 : 1) * S.pg * text.clientWidth;
  hidePop(); updatePos();
}
function blockPage(el, last) {
  const rs = el.getClientRects(); const r = (last ? rs[rs.length - 1] : rs[0]) || el.getBoundingClientRect();
  const cr = text.getBoundingClientRect(); const W = text.clientWidth;
  const off = isRtl() ? (cr.right - r.right) : (r.left - cr.left);
  return Math.max(0, Math.floor((off + Math.abs(text.scrollLeft) + 2) / W));
}
function firstBlockOnPage(i) {
  for (const el of text.querySelectorAll('.b')) if (blockPage(el, true) >= i) return +el.dataset.b;
  return 0;
}
function nextPage() { if (!S.book) return; if (S.pg < S.pgs - 1) goPage(S.pg + 1); else if (S.sec < S.book.sections.length - 1) renderSection(S.sec + 1, 0); }
function prevPage() { if (!S.book) return; if (S.pg > 0) goPage(S.pg - 1); else if (S.sec > 0) renderSection(S.sec - 1, 'last'); }
function relayout() {
  if (!S.book || document.body.dataset.view !== 'read') return;
  const keep = currentBlock();
  requestAnimationFrame(() => {
    const el = text.querySelector(`[data-b="${keep}"]`);
    if (paged()) { layoutPages(); goPage(el ? blockPage(el, false) : 0); }
    else { text.style.cssText = ''; if (el) scroller.scrollTop = el.offsetTop - 20; drawInk(); updatePos(); }
  });
}
const reader0 = $('#reader');
function setChrome(on) { if (!paged()) on = true; reader0.classList.toggle('chrome-off', !on); }
let chromeT = null;
// tap zones: edges turn the page, the middle shows or hides the bars
text.addEventListener('pointerdown', e => { S.lastPT = e.pointerType; }, true);
function tapZone(e) {
  if (!paged() || S.lastPT === 'pen' || penRecent()) return false;
  if (window.getSelection && String(window.getSelection()).length) return false;
  const f = e.clientX / window.innerWidth;
  const fwd = isRtl() ? f < 0.3 : f > 0.7, back = isRtl() ? f > 0.7 : f < 0.3;
  if (fwd) nextPage(); else if (back) prevPage(); else setChrome(reader0.classList.contains('chrome-off'));
  clearTimeout(chromeT);
  return true;
}
let swipe = null;
scroller.addEventListener('touchstart', e => { swipe = (e.touches.length === 1 && paged() && !penRecent() && e.touches[0].touchType !== 'stylus') ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: now() } : null; }, { passive: true });
scroller.addEventListener('touchend', e => {
  if (!swipe || e.touches.length) { swipe = null; return; }
  const t = e.changedTouches[0]; const dx = t.clientX - swipe.x, dy = t.clientY - swipe.y; const sw = swipe; swipe = null;
  if (penRecent() || now() - sw.t > 800 || Math.abs(dx) < 45 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
  if (window.getSelection && String(window.getSelection()).length) return;
  S.suppressClick = now();
  if (isRtl() ? dx > 0 : dx < 0) nextPage(); else prevPage();
}, { passive: true });
document.addEventListener('keydown', e => {
  if (document.body.dataset.view !== 'read' || !paged() || /^(INPUT|TEXTAREA)$/.test((e.target || {}).tagName || '')) return;
  if (e.key === 'ArrowLeft') { e.preventDefault(); isRtl() ? nextPage() : prevPage(); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); isRtl() ? prevPage() : nextPage(); }
  else if (e.key === ' ' || e.key === 'PageDown') { e.preventDefault(); nextPage(); }
  else if (e.key === 'PageUp') { e.preventDefault(); prevPage(); }
});
let wheelLock = 0;
scroller.addEventListener('wheel', e => {
  if (!paged()) return; e.preventDefault();
  if (now() < wheelLock) return; const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? (isRtl() ? -e.deltaX : e.deltaX) : e.deltaY;
  if (Math.abs(d) < 18) return; wheelLock = now() + 380; d > 0 ? nextPage() : prevPage();
}, { passive: false });
$('#pgRange').addEventListener('input', e => { goPage(+e.target.value - 1); });
function rerenderBlocks(from, to, live) {
  const nums = noteNumbers();
  const blocks = text.querySelectorAll('.b');
  const a = from == null ? 0 : from, z = to == null ? blocks.length - 1 : to;
  for (let i = a; i <= z; i++) if (blocks[i]) blocks[i].innerHTML = blockInner(i, nums, live);
}
$('#prevSec').onclick = () => S.sec > 0 && renderSection(S.sec - 1, 0);
$('#nextSec').onclick = () => S.sec < S.book.sections.length - 1 && renderSection(S.sec + 1, 0);

// ---------- position ----------
let posT = null;
function currentBlock() { if (paged()) return firstBlockOnPage(S.pg || 0); const top = scroller.scrollTop + 10; const bl = text.querySelectorAll('.b'); let b = 0; for (const el of bl) { if (el.offsetTop + el.offsetHeight > top) { b = +el.dataset.b; break; } } return b; }
function updatePos() {
  if (!S.book) return;
  const b = currentBlock(); const secs = S.book.sections;
  const before = secs.slice(0, S.sec).reduce((n, x) => n + x.b.length, 0); const all = secs.reduce((n, x) => n + x.b.length, 0) || 1;
  const pct = Math.min(1, (before + b + 1) / all);
  const remain = secs[S.sec].b.slice(b).reduce((n, x) => n + x[1].split(/\s+/).length, 0);
  const mins = Math.max(1, Math.round(remain / 180));
  $('#rPos').textContent = paged() ? 'صفحة ' + ar((S.pg || 0) + 1) + ' من ' + ar(S.pgs || 1) + ' · الفصل ' + ar(S.sec + 1) + ' من ' + ar(secs.length) : 'الفصل ' + ar(S.sec + 1) + ' من ' + ar(secs.length);
  $('#rLeft').textContent = ar(mins) + ' دقيقة لنهاية الفصل';
  $('#kLeft').textContent = (S.pg >= (S.pgs || 1) - 1 && S.sec < secs.length - 1) ? 'نهاية الفصل' : ar(mins) + ' ' + (mins > 2 && mins < 11 ? 'دقائق' : 'دقيقة') + ' متبقية في الفصل';
  $('#kPct').textContent = ar(Math.round(pct * 100)) + '٪';
  const rg = $('#pgRange'); rg.max = S.pgs || 1; rg.value = (S.pg || 0) + 1;
  $('#rBar').style.width = Math.round(pct * 100) + '%';
  S.ann.pos = { s: S.sec, b }; S.ann.pct = pct; S.meta.pct = pct; S.meta.sec = S.sec;
  clearTimeout(posT); posT = setTimeout(flushPos, 2500);
}
function flushPos() { clearTimeout(posT); if (!S.meta || !S.ann) return; saveAnn(3000); saveMetaSoon(); }
function saveAnn(ms) { S.annUpd = now(); Store.saveAnn(S.meta.id, { hl: S.ann.hl, pos: S.ann.pos, pct: S.ann.pct, upd: S.annUpd }, ms); }
function saveInk(s) { S.inkUpd[s] = now(); Store.saveInk(S.meta.id, s, { st: S.ink[s].st, upd: S.inkUpd[s] }); }
let scT = null; scroller.addEventListener('scroll', () => { hidePopSoft(); if (scT) return; scT = setTimeout(() => { scT = null; updatePos(); }, 250); }, { passive: true });
window.addEventListener('pagehide', () => { if (S.meta) { flushPos(); Store.flushAll(); saveMetaSoon(true); } });
document.addEventListener('visibilitychange', () => { if (document.hidden && S.meta) { flushPos(); Store.flushAll(); saveMetaSoon(true); } });

// ---------- tools ----------
function renderColors() {
  const pal = S.tool === 'pen' ? PEN_VARS : HL_VARS;
  $('#colors').innerHTML = [1, 2, 3].map(k => `<button class="sw" data-c="${k}" style="background:${pal[k]}" aria-label="${S.tool === 'pen' ? 'لون القلم' : HL_NAMES[k]}" aria-pressed="${S.color === k}"></button>`).join('');
  $('#colors').style.visibility = (S.tool === 'read' || S.tool === 'erase') ? 'hidden' : 'visible';
}
function setTool(t) { S.tool = t; $$('#tools [data-tool]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tool === t)); renderColors(); tooling(); }
function tooling() { $('#reader').classList.toggle('tooling', S.tool !== 'read' && (S.penSeen || matchMedia('(pointer:fine)').matches)); }
$('#tools').addEventListener('click', e => { const b = e.target.closest('[data-tool]'); if (b) setTool(b.dataset.tool); const c = e.target.closest('.sw'); if (c) { S.color = +c.dataset.c; renderColors(); } });
setTool('hl');

// ---------- undo ----------
function push(op) { S.undo.push(op); if (S.undo.length > 100) S.undo.shift(); S.redo = []; updUndo(); }
function updUndo() { $('#undo').disabled = !S.undo.length; $('#redo').disabled = !S.redo.length; }
function doUndo() { const op = S.undo.pop(); if (!op) return; op.u(); S.redo.push(op); updUndo(); }
function doRedo() { const op = S.redo.pop(); if (!op) return; op.r(); S.undo.push(op); updUndo(); }
$('#undo').onclick = doUndo; $('#redo').onclick = doRedo;
function hlOp(added, removed) {
  const apply = (add, rem) => { const ids = new Set(rem.map(h => h.id)); S.ann.hl = S.ann.hl.filter(h => !ids.has(h.id)).concat(add); if (S.sec !== null) rerenderBlocks(); saveAnn(); };
  apply(added, removed);
  push({ u: () => apply(removed, added), r: () => apply(added, removed) });
}
function inkOp(s, added, removed) {
  const apply = (add, rem) => { const ids = new Set(rem.map(x => x.id)); S.ink[s].st = S.ink[s].st.filter(x => !ids.has(x.id)).concat(add); if (S.sec === s) { drawInk(); rerenderBlocks(); } saveInk(s); };
  apply(added, removed);
  push({ u: () => apply(removed, added), r: () => apply(added, removed) });
}

// ---------- text positions ----------
function caretAt(x, y) {
  if (document.caretRangeFromPoint) { const r = document.caretRangeFromPoint(x, y); return r ? { node: r.startContainer, off: r.startOffset } : null; }
  if (document.caretPositionFromPoint) { const p = document.caretPositionFromPoint(x, y); return p ? { node: p.offsetNode, off: p.offset } : null; }
  return null;
}
function offsetIn(el, node, off) {
  let total = 0; const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let t = w.nextNode(); t; t = w.nextNode()) {
    if (t.parentElement.closest('sup.nb,.inkdot')) continue;
    if (node.nodeType === 3) {
      if (t === node) return total + Math.min(off, t.length);
      if (node.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_PRECEDING) total += t.length; else return total;
    } else {
      const child = node.childNodes[off];
      if (child) { if (child === t || child.contains(t) || (child.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING)) return total; total += t.length; }
      else { if (node.contains(t) || (node.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_PRECEDING)) total += t.length; else return total; }
    }
  }
  return total;
}
function posFrom(node, off) {
  if (!node) return null;
  const el = (node.nodeType === 3 ? node.parentElement : node).closest('.b');
  if (!el || !text.contains(el)) return null;
  const sup = (node.nodeType === 3 ? node.parentElement : node).closest('sup.nb,.inkdot');
  if (sup) { node = sup.parentNode; off = Array.prototype.indexOf.call(node.childNodes, sup); }
  return { b: +el.dataset.b, o: offsetIn(el, node, off) };
}
const posAt = (x, y) => { const c = caretAt(x, y); return c ? posFrom(c.node, c.off) : null; };
function snap(b1, o1, b2, o2) {
  const blocks = S.book.sections[S.sec].b;
  const s1 = blocks[b1][1], s2 = blocks[b2][1];
  while (o1 > 0 && !/\s/.test(s1[o1 - 1])) o1--;
  while (o2 < s2.length && !/\s/.test(s2[o2])) o2++;
  while (o1 < s1.length && /[\s،,.؛:!?«»"'()\-]/.test(s1[o1]) && !(b1 === b2 && o1 >= o2)) o1++;
  while (o2 > 0 && /[\s،,.؛:!?«»"'()\-]/.test(s2[o2 - 1]) && !(b1 === b2 && o2 <= o1)) o2--;
  return { b1, o1, b2, o2 };
}
function order(a, b) { return (a.b < b.b || (a.b === b.b && a.o <= b.o)) ? [a, b] : [b, a]; }
function textOf(h) { const bl = S.book.sections[h.s].b; let t = ''; for (let i = h.b1; i <= h.b2; i++) { const s = bl[i][1]; t += (i > h.b1 ? ' ' : '') + s.slice(i === h.b1 ? h.o1 : 0, i === h.b2 ? h.o2 : s.length); } return t.slice(0, 600); }
const hlAt = p => S.ann.hl.filter(h => h.s === S.sec && (h.b1 < p.b || (h.b1 === p.b && h.o1 <= p.o)) && (h.b2 > p.b || (h.b2 === p.b && h.o2 >= p.o)));

// ---------- palm rejection ----------
let penDown = false, penAt = 0, twoF = null;
const reader = $('#reader');
const penRecent = () => penDown || now() - penAt < 500;
reader.addEventListener('pointerdown', e => { if (e.pointerType === 'pen') { penDown = true; penAt = now(); if (!S.penSeen) { S.penSeen = true; tooling(); } } }, true);
reader.addEventListener('pointermove', e => { if (e.pointerType === 'pen') penAt = now(); }, true);
const penUp = e => { if (e.pointerType === 'pen') { penDown = false; penAt = now(); } };
reader.addEventListener('pointerup', penUp, true); reader.addEventListener('pointercancel', penUp, true);
function inPalm(t) { const r = $('#palm').getBoundingClientRect(); return r.width && t.clientX >= r.left && t.clientX <= r.right && t.clientY >= r.top && t.clientY <= r.bottom; }
function touchGuard(e) {
  const active = S.tool !== 'read';
  for (const t of e.changedTouches) {
    if (t.touchType === 'stylus') { if (active) { e.preventDefault(); return; } continue; }
    if (active && (penRecent() || inPalm(t) || (t.radiusX || 0) > 26)) { e.preventDefault(); return; }
  }
}
scroller.addEventListener('touchstart', e => {
  touchGuard(e);
  if (e.touches.length === 2 && !penRecent()) twoF = { t: now(), x: e.touches[0].clientX, y: e.touches[0].clientY, moved: false }; else if (e.touches.length > 2) twoF = null;
}, { passive: false });
scroller.addEventListener('touchmove', e => { touchGuard(e); if (twoF) { const t = e.touches[0]; if (t && Math.hypot(t.clientX - twoF.x, t.clientY - twoF.y) > 12) twoF.moved = true; } }, { passive: false });
scroller.addEventListener('touchend', e => { if (twoF && e.touches.length === 0) { if (!twoF.moved && now() - twoF.t < 320) { doUndo(); toast('تراجعت'); } twoF = null; } }, { passive: true });

// ---------- drawing on text (highlight / underline / erase) ----------
const draws = pt => pt === 'pen' || pt === 'mouse';
text.addEventListener('pointerdown', e => {
  if (!draws(e.pointerType) || S.tool === 'read' || e.button > 0) return;
  if (e.target.closest('button,.inkdot,sup.nb')) return;
  const p = posAt(e.clientX, e.clientY); if (!p) return;
  e.preventDefault(); hidePop();
  try { text.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  S.drag = { kind: S.tool === 'erase' ? 'erase' : 'hl', start: p, last: p, id: e.pointerId, removed: [], moved: false, x: e.clientX, y: e.clientY };
  if (S.drag.kind === 'erase') eraseText(p);
});
let rafT = null;
text.addEventListener('pointermove', e => {
  const d = S.drag; if (!d || d.id !== e.pointerId) return;
  e.preventDefault();
  if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6) d.moved = true;
  const p = posAt(e.clientX, e.clientY); if (!p) return;
  if (d.kind === 'erase') { eraseText(p); return; }
  d.last = p;
  if (rafT) return;
  rafT = requestAnimationFrame(() => {
    rafT = null; if (!S.drag || !d.moved) return;
    const [a, z] = order(d.start, d.last); const sn = snap(a.b, a.o, z.b, z.o);
    const prev = d.live; d.live = { id: 'live', s: S.sec, ...sn, c: S.color, u: S.tool === 'pen' };
    const lo = Math.min(sn.b1, prev ? prev.b1 : sn.b1), hi = Math.max(sn.b2, prev ? prev.b2 : sn.b2);
    rerenderBlocks(lo, hi, d.live);
  });
});
function endDrag(e) {
  const d = S.drag; if (!d || d.id !== e.pointerId) return;
  S.drag = null;
  if (d.kind === 'erase') { if (d.removed.length) push({ u: () => { S.ann.hl = S.ann.hl.concat(d.removed); rerenderBlocks(); saveAnn(); }, r: () => { const ids = new Set(d.removed.map(h => h.id)); S.ann.hl = S.ann.hl.filter(h => !ids.has(h.id)); rerenderBlocks(); saveAnn(); } }); return; }
  if (!d.moved || !d.live) { rerenderBlocks(); const hs = hlAt(d.start); if (hs.length) showHlPop(hs[hs.length - 1], e.clientX, e.clientY); return; }
  const h = Object.assign({}, d.live, { id: uidGen(), ts: now() });
  if (h.b1 === h.b2 && h.o1 >= h.o2) { rerenderBlocks(); return; }
  h.text = textOf(h);
  hlOp([h], []);
  S.suppressClick = now();
  if (autoNote()) openHlNote(h, e.clientX, e.clientY, true);
}
text.addEventListener('pointerup', endDrag); text.addEventListener('pointercancel', endDrag);
function eraseText(p) {
  const hs = hlAt(p); if (!hs.length) return;
  const ids = new Set(hs.map(h => h.id)); S.drag.removed.push(...hs);
  S.ann.hl = S.ann.hl.filter(h => !ids.has(h.id)); rerenderBlocks(); saveAnn();
}

// taps with a finger on a highlight, note number or ink marker
text.addEventListener('click', e => {
  if (S.suppressClick && now() - S.suppressClick < 400) return;
  const dot = e.target.closest('.inkdot'); if (dot) { showInkSheet(+dot.dataset.ink); return; }
  const m = e.target.closest('mark[data-h],sup.nb');
  if (!m) { if (!e.target.closest('button,a')) tapZone(e); return; }
  if (window.getSelection && String(window.getSelection()).length) return;
  const h = S.ann.hl.find(x => x.id === m.dataset.h); if (h) showHlPop(h, e.clientX, e.clientY);
});

// selection → highlight (finger on phone/iPad without pen, mouse in read mode)
let selT = null;
document.addEventListener('selectionchange', () => {
  clearTimeout(selT);
  selT = setTimeout(() => {
    if (document.body.dataset.view !== 'read') return;
    const sel = window.getSelection(); if (!sel || sel.isCollapsed || !sel.rangeCount) return;
    const r = sel.getRangeAt(0); if (!text.contains(r.commonAncestorContainer)) return;
    const a = posFrom(r.startContainer, r.startOffset), z = posFrom(r.endContainer, r.endOffset); if (!a || !z) return;
    const rect = r.getBoundingClientRect();
    showPop(`${[1, 2, 3].map(k => `<button class="sw" data-sel="${k}" style="background:${HL_VARS[k]}" aria-label="ظلّل: ${HL_NAMES[k]}"></button>`).join('')}<button class="t" data-sel="copy">نسخ</button>`, rect.left + rect.width / 2, rect.bottom + 8, true);
    pop.onclick = ev => {
      const b = ev.target.closest('[data-sel]'); if (!b) return;
      if (b.dataset.sel === 'copy') { copyText(String(sel)); hidePop(); return; }
      const sn = snap(a.b, a.o, z.b, z.o); const h = Object.assign({ id: uidGen(), s: S.sec, c: +b.dataset.sel, u: false, ts: now() }, sn); h.text = textOf(h);
      sel.removeAllRanges(); hidePop(); hlOp([h], []);
      if (autoNote()) openHlNote(h, rect.left + rect.width / 2, rect.bottom, true);
    };
  }, 350);
});

// ---------- note box (opens after highlighting) ----------
const autoNote = () => SET.autoNote !== 'off';
let nbClose = null;
function noteBox(o) {
  if (nbClose) nbClose(true);
  const b = $('#nbox');
  b.innerHTML = `<div class="nbh"><b>${esc(o.title || 'ملاحظة')}</b>${o.fresh ? '<span>تُحفظ في صفحة الحواشي</span>' : ''}</div>
    ${o.image ? `<img class="nbimg" src="${o.image}"${snapWAttr(o.image)} alt="لقطة من المقطع المظلل">` : ''}
    <textarea id="nbT" rows="3" placeholder="اكتب ملاحظتك هنا، أو اكتب عليها بالقلم مباشرة">${esc(o.value || '')}</textarea>
    <div class="nbr">${o.value && o.onDelete ? '<button class="btn ghost" data-nb="del">احذف الملاحظة</button>' : ''}<span style="flex:1"></span><button class="btn ghost" data-nb="skip">${o.fresh ? 'تخطَّ' : 'إلغاء'}</button><button class="btn" data-nb="ok">حفظ</button></div>`;
  b.hidden = false;
  const w = b.offsetWidth, h = b.offsetHeight, vh = (window.visualViewport ? visualViewport.height : window.innerHeight);
  const left = Math.max(8, Math.min(window.innerWidth - w - 8, o.x - w / 2));
  let top = o.y + 18; if (top + h > vh - 8 || o.y > vh * 0.5) top = Math.max(8, o.y - h - 24);
  b.style.left = left + 'px'; b.style.top = top + 'px';
  const t = $('#nbT');
  try { t.focus({ preventScroll: true }); } catch (e) { t.focus(); }
  const original = (o.value || '').trim();
  const close = save => {
    if (nbClose !== close) return;
    nbClose = null; document.removeEventListener('pointerdown', outside, true);
    const v = t.value.trim(); b.hidden = true; b.innerHTML = '';
    if (save && v !== original) o.onSave(v);
  };
  const outside = e => { if (!b.contains(e.target)) close(true); };
  setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
  b.onclick = e => {
    const a = e.target.closest('[data-nb]'); if (!a) return;
    if (a.dataset.nb === 'ok') close(true);
    else if (a.dataset.nb === 'skip') close(false);
    else if (a.dataset.nb === 'del') { close(false); o.onDelete(); }
  };
  t.onkeydown = e => { if (e.key === 'Escape') close(false); if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) close(true); };
  nbClose = close;
  return {};
}
// a picture of a highlighted passage, drawn like the page it came from
const snapCache = new Map();
function textSnap(text, c, u, dir) {
  const key = [text, c, u, dir].join('|'); if (snapCache.has(key)) return snapCache.get(key);
  const dpr = 2, pad = 16, fs = 19, lh = Math.round(fs * 1.9); let Wd = 440;
  const font = `${fs}px "Thmanyah Serif Text", "Thmanyah Sans", serif`;
  const cv = document.createElement('canvas'); const ctx = cv.getContext('2d');
  ctx.font = font; ctx.direction = dir === 'ltr' ? 'ltr' : 'rtl';
  const words = String(text || '').split(/\s+/).filter(Boolean); const lines = []; let line = '';
  for (const w of words) { const t = line ? line + ' ' + w : w; if (line && ctx.measureText(t).width > Wd - pad * 2) { lines.push(line); line = w; } else line = t; }
  if (line) lines.push(line);
  if (lines.length > 7) { lines.length = 7; lines[6] += ' …'; }
  Wd = Math.min(Wd, Math.ceil(Math.max(40, ...lines.map(l => ctx.measureText(l).width))) + pad * 2 + 4);
  cv.width = Wd * dpr; cv.height = (pad * 2 + Math.max(1, lines.length) * lh) * dpr;
  ctx.scale(dpr, dpr); ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, Wd, cv.height / dpr);
  ctx.font = font; ctx.direction = dir === 'ltr' ? 'ltr' : 'rtl'; ctx.textAlign = 'start'; ctx.textBaseline = 'middle';
  const bg = { 1: '#F6E7A6', 2: '#D9E4FB', 3: '#F9D9D0' }, ul = { 1: '#E9C94A', 2: '#1E5BD6', 3: '#E2462C' };
  lines.forEach((l, i) => {
    const y = pad + i * lh + lh / 2, w = ctx.measureText(l).width, x = ctx.direction === 'rtl' ? Wd - pad : pad, left = ctx.direction === 'rtl' ? x - w : x;
    if (!u) { ctx.fillStyle = bg[c] || bg[1]; ctx.fillRect(left - 2, y - fs * 0.78, w + 4, fs * 1.56); }
    ctx.fillStyle = '#0D0D0D'; ctx.fillText(l, x, y);
    if (u) { ctx.fillStyle = ul[c] || ul[1]; ctx.fillRect(left, y + fs * 0.72, w, 2); }
  });
  const url = cv.toDataURL('image/png'); snapCache.set(key, url); snapW.set(url, Wd); return url;
}
const snapW = new Map();
const snapWAttr = u => snapW.has(u) ? ` width="${snapW.get(u)}"` : '';
function openHlNote(h, x, y, fresh) {
  const setNote = v => { const cur = S.ann.hl.find(z => z.id === h.id); if (!cur) return; hlOp([Object.assign({}, cur, { note: v || undefined, ts: now() })], [cur]); if (v) toast('حُفظت الملاحظة في الحواشي'); };
  noteBox({ x, y, fresh, image: textSnap(h.text || textOf(h), h.c, h.u, S.book && S.book.dir), value: h.note, title: 'ملاحظة على: ' + HL_NAMES[h.c], onSave: setNote, onDelete: () => setNote('') });
}

// ---------- popovers ----------
function showPop(html, x, y, below) {
  pop.innerHTML = html; pop.hidden = false;
  const w = pop.offsetWidth, h = pop.offsetHeight;
  let left = Math.max(8, Math.min(window.innerWidth - w - 8, x - w / 2));
  let top = below ? y : y + 14; if (top + h > window.innerHeight - 8) top = Math.max(8, y - h - 24);
  pop.style.left = left + 'px'; pop.style.top = top + 'px';
}
function hidePop() { pop.hidden = true; pop.onclick = null; }
function hidePopSoft() { if (!pop.hidden && !pop.querySelector('textarea')) hidePop(); }
function showHlPop(h, x, y) {
  const html = `${[1, 2, 3].map(k => `<button class="sw" data-k="${k}" style="background:${HL_VARS[k]}" aria-label="${HL_NAMES[k]}" aria-pressed="${h.c === k}"></button>`).join('')}
    <button class="t hi" data-a="note">${h.note ? 'الملاحظة' : 'ملاحظة'}</button><button class="t" data-a="u">${h.u ? 'تظليل' : 'تسطير'}</button><button class="t" data-a="copy">نسخ</button><button class="t" data-a="del">حذف</button>`;
  showPop(html, x, y);
  pop.onclick = e => {
    const k = e.target.closest('[data-k]'); const a = e.target.closest('[data-a]');
    if (k) { const old = Object.assign({}, h); const nw = Object.assign({}, h, { c: +k.dataset.k }); hlOp([nw], [old]); hidePop(); return; }
    if (!a) return;
    if (a.dataset.a === 'del') { hlOp([], [h]); hidePop(); }
    if (a.dataset.a === 'copy') { copyText(h.text || textOf(h)); hidePop(); }
    if (a.dataset.a === 'u') { hlOp([Object.assign({}, h, { u: !h.u })], [h]); hidePop(); }
    if (a.dataset.a === 'note') { hidePop(); openHlNote(h, x, y, false); }
  };
}
document.addEventListener('pointerdown', e => { if (!pop.hidden && !pop.contains(e.target) && !text.contains(e.target)) hidePop(); });
async function copyText(t) { try { await navigator.clipboard.writeText(t); toast('نُسخ'); } catch (e) { modal(`<h3>انسخ النص</h3><label>النص<textarea style="min-height:160px;border:1.5px solid var(--line);border-radius:12px;padding:10px;font-size:15px">${esc(t)}</textarea></label><div class="row"><button class="btn" data-r="no">تم</button></div>`); } }

// ---------- margin ink ----------
const fsPx = () => SET.fs;
function anchorFor(clientY) {
  const bl = text.querySelectorAll('.b'); let pick = bl[0];
  for (const el of bl) { if (el.getBoundingClientRect().top <= clientY) pick = el; else break; }
  return pick;
}
function outline(pts) {
  if (!pts.length) return '';
  if (pts.length === 1) { const p = pts[0], r = Math.max(0.8, p.w / 2); return `M${p.x - r},${p.y}a${r},${r} 0 1,0 ${r * 2},0a${r},${r} 0 1,0 ${-r * 2},0`; }
  const sm = pts.map((p, i) => { const a = pts[Math.max(0, i - 1)], c = pts[Math.min(pts.length - 1, i + 1)]; return { x: (a.x + 2 * p.x + c.x) / 4, y: (a.y + 2 * p.y + c.y) / 4, w: p.w }; });
  const L = [], R = [];
  for (let i = 0; i < sm.length; i++) {
    const a = sm[Math.max(0, i - 1)], c = sm[Math.min(sm.length - 1, i + 1)];
    let dx = c.x - a.x, dy = c.y - a.y; const len = Math.hypot(dx, dy) || 1; dx /= len; dy /= len;
    const hw = sm[i].w / 2; L.push([sm[i].x - dy * hw, sm[i].y + dx * hw]); R.push([sm[i].x + dy * hw, sm[i].y - dx * hw]);
  }
  const f = n => n.toFixed(1);
  const end = sm[sm.length - 1], st = sm[0];
  return 'M' + L.map(p => f(p[0]) + ',' + f(p[1])).join('L') + `A${f(end.w / 2)},${f(end.w / 2)} 0 0,1 ` + R.slice().reverse().map(p => f(p[0]) + ',' + f(p[1])).join('L') + `A${f(st.w / 2)},${f(st.w / 2)} 0 0,1 ${f(L[0][0])},${f(L[0][1])}Z`;
}
function strokeAbs(st, mRect, blockTops) {
  const top = blockTops[st.a]; if (top == null) return null;
  const out = []; const p = st.p;
  for (let i = 0; i < p.length; i += 3) {
    const pr = p[i + 2] / 100;
    const w = st.k === 'hl' ? 14 : Math.max(1.1, 2.6 * (0.35 + 1.3 * pr));
    out.push({ x: p[i] / 1000 * mRect.width, y: top + p[i + 1] / 100 * fsPx(), w });
  }
  return out;
}
function blockTopsRel() {
  const mr = margin.getBoundingClientRect(); const tops = {};
  text.querySelectorAll('.b').forEach(el => { tops[+el.dataset.b] = el.getBoundingClientRect().top - mr.top; });
  return { tops, mr };
}
function inkPath(st, mr, tops) {
  const pts = strokeAbs(st, mr, tops); if (!pts) return '';
  const pal = st.k === 'hl' ? HL_VARS : PEN_VARS;
  if (st.k === 'hl') return `<path d="M${pts.map(q => q.x.toFixed(1) + ',' + q.y.toFixed(1)).join('L')}" fill="none" stroke="${pal[st.c] || pal[1]}" stroke-width="14" stroke-linecap="round" stroke-linejoin="round" opacity=".38" data-s="${esc(st.id)}"/>`;
  return `<path d="${outline(pts)}" fill="${pal[st.c] || pal[1]}" data-s="${esc(st.id)}"/>`;
}
function drawInk() {
  if (!S.book || getComputedStyle(margin).display === 'none') { inkSvg.innerHTML = ''; return; }
  const ink = S.ink[S.sec]; if (!ink) { inkSvg.innerHTML = ''; return; }
  const { tops, mr } = blockTopsRel();
  inkSvg.innerHTML = ink.st.map(st => inkPath(st, mr, tops)).join('') + '<path id="livePath"/>';
}
let resizeT = null; window.addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(() => { if (document.body.dataset.view === 'read') { if (paged()) relayout(); else drawInk(); } }, 150); });

margin.addEventListener('pointerdown', e => {
  if (!draws(e.pointerType) || S.tool === 'read' || e.button > 0) return;
  e.preventDefault(); hidePop();
  try { margin.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  const mr = margin.getBoundingClientRect();
  if (S.tool === 'erase') { S.mdrag = { erase: true, id: e.pointerId, removed: [] }; eraseInk(e.clientX, e.clientY); return; }
  const anchor = anchorFor(e.clientY); if (!anchor) return;
  const atop = anchor.getBoundingClientRect().top;
  S.mdrag = { id: e.pointerId, a: +anchor.dataset.b, atop, mr, p: [], k: S.tool === 'hl' ? 'hl' : 'pen', c: S.color };
  addPts(e);
});
function addPts(e) {
  const d = S.mdrag; const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
  for (const ev of (evs.length ? evs : [e])) {
    const pr = ev.pointerType === 'pen' ? (ev.pressure || 0.5) : 0.5;
    d.p.push(Math.round((ev.clientX - d.mr.left) / d.mr.width * 1000), Math.round((ev.clientY - d.atop) / fsPx() * 100), Math.round(pr * 100));
  }
  if (rafT) return;
  rafT = requestAnimationFrame(() => {
    rafT = null; if (!S.mdrag) return;
    const { tops, mr } = blockTopsRel(); const lp = inkSvg.querySelector('#livePath');
    const tmp = { id: 'live', a: d.a, p: d.p, k: d.k, c: d.c };
    const html = inkPath(tmp, mr, tops);
    if (lp) lp.outerHTML = html.replace('<path ', '<path id="livePath" ');
  });
}
margin.addEventListener('pointermove', e => {
  const d = S.mdrag; if (!d || d.id !== e.pointerId) return; e.preventDefault();
  if (d.erase) { eraseInk(e.clientX, e.clientY); return; }
  addPts(e);
});
function endInk(e) {
  const d = S.mdrag; if (!d || d.id !== e.pointerId) return; S.mdrag = null;
  if (d.erase) { if (d.removed.length) { const s = S.sec, rem = d.removed; push({ u: () => { S.ink[s].st = S.ink[s].st.concat(rem); drawInk(); rerenderBlocks(); saveInk(s); }, r: () => { const ids = new Set(rem.map(x => x.id)); S.ink[s].st = S.ink[s].st.filter(x => !ids.has(x.id)); drawInk(); rerenderBlocks(); saveInk(s); } }); } return; }
  if (d.p.length < 3) { drawInk(); return; }
  inkOp(S.sec, [{ id: uidGen(), a: d.a, k: d.k, c: d.c, p: d.p }], []);
}
margin.addEventListener('pointerup', endInk); margin.addEventListener('pointercancel', endInk);
function eraseInk(x, y) {
  const ink = S.ink[S.sec]; if (!ink) return;
  const { tops, mr } = blockTopsRel(); const lx = x - mr.left, ly = y - mr.top;
  const hit = ink.st.filter(st => { const pts = strokeAbs(st, mr, tops); return pts && pts.some(q => Math.hypot(q.x - lx, q.y - ly) < 14); });
  if (!hit.length) return;
  const ids = new Set(hit.map(x => x.id)); ink.st = ink.st.filter(x => !ids.has(x.id)); S.mdrag.removed.push(...hit); drawInk(); rerenderBlocks(); saveInk(S.sec);
}

// ink viewer on narrow screens
function showInkSheet(b) {
  const ink = S.ink[S.sec]; const sts = ink ? ink.st.filter(s => s.a === b) : []; if (!sts.length) return;
  const W = 300, fs = 20; let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
  const paths = sts.map(st => { const pts = []; for (let i = 0; i < st.p.length; i += 3) { const x = st.p[i] / 1000 * W, y = st.p[i + 1] / 100 * fs; minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); pts.push({ x, y, w: st.k === 'hl' ? 14 : Math.max(1.1, 2.6 * (0.35 + 1.3 * st.p[i + 2] / 100)) }); } return { st, pts }; });
  const pad = 16, vb = `${minX - pad} ${minY - pad} ${maxX - minX + pad * 2} ${maxY - minY + pad * 2}`;
  const body = paths.map(({ st, pts }) => st.k === 'hl' ? `<path d="M${pts.map(q => q.x.toFixed(1) + ',' + q.y.toFixed(1)).join('L')}" fill="none" stroke="${HL_VARS[st.c]}" stroke-width="14" stroke-linecap="round" opacity=".38"/>` : `<path d="${outline(pts)}" fill="${PEN_VARS[st.c]}"/>`).join('');
  const sh = $('#sheet'); sh.innerHTML = `<div class="grab"></div><div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px"><b>ما كتبته في الهامش هنا</b><button class="ib" id="shX" aria-label="إغلاق"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div><svg viewBox="${vb}" role="img" aria-label="كتابة بخط اليد">${body}</svg>`;
  sh.hidden = false; $('#shX').onclick = () => { sh.hidden = true; };
}

// ---------- drawers: contents, book notes, settings ----------
function openDrawer(title, html, bind) { $('#dTitle').textContent = title; $('#dBody').innerHTML = html; $('#drawer').hidden = false; if (bind) bind($('#dBody')); }
$('#dClose').onclick = () => { $('#drawer').hidden = true; };
$('#rToc').onclick = () => openDrawer('الفهرس', S.book.sections.map((s, i) => `<button class="ditem" data-s="${i}" aria-current="${i === S.sec}">${esc(s.t)}<small>${ar(s.b.length)} فقرة</small></button>`).join(''), body => body.onclick = e => { const b = e.target.closest('[data-s]'); if (b) { $('#drawer').hidden = true; renderSection(+b.dataset.s, 0); } });
$('#rNotes').onclick = () => {
  const hs = S.ann.hl.slice().sort((a, b) => a.s - b.s || a.b1 - b.b1 || a.o1 - b.o1);
  const html = hs.length ? hs.map(h => `<button class="ditem" data-h="${esc(h.id)}"><small><span class="dot" style="display:inline-block;background:${HL_VARS[h.c]};vertical-align:middle;margin-inline-end:6px"></span>${esc(S.book.sections[h.s] ? S.book.sections[h.s].t : '')}</small>${esc(h.text || '')}${h.note ? `<small style="color:var(--ink)">${esc(h.note)}</small>` : ''}</button>`).join('') : '<p style="color:var(--muted);padding:12px">لم تظلّل شيئاً في هذا الكتاب بعد.</p>';
  openDrawer('حواشي هذا الكتاب', html, body => body.onclick = async e => { const b = e.target.closest('[data-h]'); if (!b) return; const h = S.ann.hl.find(x => x.id === b.dataset.h); if (!h) return; $('#drawer').hidden = true; await renderSection(h.s, h.b1); });
};
$('#rAa').onclick = () => {
  const seg = (key, opts) => `<div class="seg">${opts.map(([v, l]) => `<button data-k="${key}" data-v="${v}" aria-pressed="${String(SET[key]) === String(v)}">${l}</button>`).join('')}</div>`;
  const themes = [['auto', 'تلقائي', 'linear-gradient(135deg,#FFFFFF 50%,#0C0C0C 50%)', '#888'], ['white', 'أبيض', '#FFFFFF', '#0D0D0D'], ['sepia', 'بيج', '#F8F1E3', '#5B4636'], ['green', 'أخضر', '#D5E8D4', '#203A26'], ['black', 'أسود', '#000000', '#CFCFCF']];
  const fonts = [['thmanyah', 'ثمانية'], ['amiri', 'أميري'], ['naskh', 'نسخ'], ['sans', 'بلا زخرفة']];
  openDrawer('العرض', `<div class="kgroup"><span class="klbl">لون الصفحة</span><div class="kthemes">${themes.map(([v, l, bg, fg]) => `<button class="kth" data-k="kt" data-v="${v}" aria-pressed="${SET.kt === v}"><span style="background:${bg};color:${fg}">${v === 'auto' ? '' : 'أ'}</span>${l}</button>`).join('')}</div></div>
    <div class="kgroup"><span class="klbl">الخط</span><div class="kfonts">${fonts.map(([v, l]) => `<button class="kfo" data-k="kfont" data-v="${v}" aria-pressed="${SET.kfont === v}" style="font-family:${KFONTS[v].replace(/"/g, "'")}">${l}</button>`).join('')}</div></div>
    <div class="setrow"><span>حجم الخط</span><div class="seg"><button data-fs="-1" aria-label="أصغر">أ−</button><button aria-pressed="true" disabled>${ar(SET.fs)}</button><button data-fs="1" aria-label="أكبر">أ+</button></div></div>
    <div class="setrow"><span>تباعد الأسطر</span>${seg('lh', [[1.8, 'ضيق'], [2, 'وسط'], [2.3, 'واسع']])}</div>
    <div class="setrow"><span>الهوامش</span>${seg('kmargin', [['n', 'ضيقة'], ['m', 'متوسطة'], ['w', 'واسعة']])}</div>
    <div class="setrow"><span>مظهر التطبيق</span>${seg('theme', [['auto', 'تلقائي'], ['light', 'فاتح'], ['dark', 'داكن']])}</div>
    <div class="setrow"><span>طريقة القراءة</span>${seg('kmode', [['pages', 'صفحات'], ['scroll', 'تمرير مع الهامش']])}</div>
    <div class="setrow"><span>مربع الملاحظة بعد التظليل</span>${seg('autoNote', [['on', 'يفتح تلقائياً'], ['off', 'عند الطلب']])}</div>
    ${paged() ? '<p class="khelp">انقر طرف الصفحة أو اسحب بإصبعك لتقليبها، وانقر وسطها لإظهار الأدوات. القلم يظلّل ولا يقلّب.</p>' : `<div class="setrow"><span>جهة الهامش</span>${seg('mside', [['left', 'يسار'], ['right', 'يمين']])}</div><p class="khelp">في طريقة التمرير يظهر الهامش بجانب النص لتكتب فيه بالقلم.</p>`}`, body => body.onclick = e => {
    const f = e.target.closest('[data-fs]'); const k = e.target.closest('[data-k]');
    if (f) { SET.fs = Math.max(15, Math.min(30, SET.fs + +f.dataset.fs)); saveSet(); }
    else if (k) { const v = k.dataset.v; SET[k.dataset.k] = k.dataset.k === 'lh' ? +v : v; saveSet(); }
    else return;
    $('#rAa').click(); relayout();
  });
};

// ================= NOTES =================
async function renderNotes() {
  $('#nCards').innerHTML = '<p class="empty">يجري تحميل حواشيك…</p>';
  try { await document.fonts.load('19px "Thmanyah Serif Text"'); } catch (e) { /* draw with fallback font */ }
  const anns = await Store.allAnns();
  const books = allBooks(); const byId = Object.fromEntries(books.map(b => [b.id, b]));
  const items = [];
  for (const a of anns) {
    const b = byId[a.book]; if (!b) continue;
    for (const h of (a.hl || [])) items.push({ h, b });
    for (const n of (a.pn || [])) { const pi = b.pages ? b.pages.indexOf(n.k) : -1; if (pi < 0) continue; items.push({ b, pdf: true, k: n.k, pi, img: n.img, h: { id: n.id, c: n.ci != null && n.ci < 3 ? n.ci + 1 : 0, col: n.col, text: n.q || '', note: n.note, ts: n.ts } }); }
  }
  const counts = {}; items.forEach(x => { counts[x.b.id] = (counts[x.b.id] || 0) + 1; });
  const cc = { 1: 0, 2: 0, 3: 0 }; items.forEach(x => { cc[x.h.c] = (cc[x.h.c] || 0) + 1; });
  $('#nBooks').innerHTML = `<button class="frow" data-nb="all" aria-pressed="${S.nBook === 'all'}">كل الكتب<span class="n">${ar(items.length)}</span></button>` + books.filter(b => counts[b.id]).map(b => `<button class="frow" data-nb="${esc(b.id)}" aria-pressed="${S.nBook === b.id}">${esc(b.title)}<span class="n">${ar(counts[b.id])}</span></button>`).join('');
  $('#nColors').innerHTML = [1, 2, 3].map(k => `<button class="frow" data-nc="${k}" aria-pressed="${S.nColor === k}"><span class="dot" style="background:${HL_VARS[k]}"></span>${HL_NAMES[k]}<span class="n">${ar(cc[k] || 0)}</span></button>`).join('');
  let list = items.filter(x => (S.nBook === 'all' || x.b.id === S.nBook) && (!S.nColor || x.h.c === S.nColor) && (!S.nOnly || x.h.note));
  $('#nOnly').setAttribute('aria-pressed', !!S.nOnly);
  const q = S.nq.trim(); if (q) list = list.filter(x => ((x.h.note || '') + ' ' + (x.pdf ? '' : (x.h.text || ''))).includes(q));
  list.sort((a, b) => (b.h.ts || 0) - (a.h.ts || 0));
  $('#nTitle').textContent = S.nBook === 'all' ? 'كل الحواشي' : (byId[S.nBook] ? byId[S.nBook].title : 'الحواشي');
  S.nList = list;
  const imgSrc = v => !v ? '' : (/^data:image\/jpeg;base64,/.test(v) ? v : (/^[a-z0-9]{32}$/.test(v) ? '/_blob/' + v : ''));
  $('#nCards').innerHTML = list.length ? list.map((x, i) => `<article class="ncard"><div class="ref"><span class="dot" style="background:${x.pdf && x.h.col && /^#[0-9A-Fa-f]{6}$/.test(x.h.col) ? x.h.col : HL_VARS[x.h.c || 1]}"></span>${esc(x.b.title)}${x.pdf ? ' · صفحة ' + ar(x.pi + 1) : ''}</div>
    ${x.pdf ? (imgSrc(x.img) ? `<img class="nimg" src="${imgSrc(x.img)}" alt="لقطة من الصفحة">` : '') : (u => `<img class="nimg" src="${u}"${snapWAttr(u)} alt="لقطة من المقطع المظلل">`)(textSnap(x.h.text || '', x.h.c, x.h.u, x.b.dir))}${x.h.note ? `<div class="note">${esc(x.h.note)}</div>` : ''}
    <div class="acts"><button class="btn" data-go="${i}">افتح في الكتاب</button><button class="btn ghost" data-cp="${i}">نسخ</button></div></article>`).join('') : `<p class="empty">${items.length ? 'لا حواشي تطابق هذه التصفية.' : 'لا حواشي بعد. افتح كتاباً وظلّل ما يهمك، وسيظهر هنا.'}</p>`;
}
$('#nBooks').addEventListener('click', e => { const b = e.target.closest('[data-nb]'); if (b) { S.nBook = b.dataset.nb; renderNotes(); } });
$('#nColors').addEventListener('click', e => { const b = e.target.closest('[data-nc]'); if (b) { S.nColor = S.nColor === +b.dataset.nc ? 0 : +b.dataset.nc; renderNotes(); } });
$('#nOnly').addEventListener('click', () => { S.nOnly = !S.nOnly; renderNotes(); });
$('#nq').addEventListener('input', e => { S.nq = e.target.value; clearTimeout(S.nqT); S.nqT = setTimeout(renderNotes, 200); });
$('#nCards').addEventListener('click', async e => {
  const g = e.target.closest('[data-go]'), c = e.target.closest('[data-cp]');
  if (c) { const x = S.nList[+c.dataset.cp]; copyText((x.h.note || '') + '\n— ' + x.b.title + (x.pdf ? '، صفحة ' + ar(x.pi + 1) : '')); }
  if (g) { const x = S.nList[+g.dataset.go]; if (x.pdf) { await openBook(x.b); Pages.goToKey(x.k); return; } await openBook(x.b); if (S.book) await renderSection(x.h.s, x.h.b1); }
});
$('#copyAll').onclick = () => {
  const list = S.nList || []; if (!list.length) { toast('لا حواشي لنسخها'); return; }
  const groups = {}; list.forEach(x => { (groups[x.b.title] = groups[x.b.title] || []).push(x); });
  const md = Object.entries(groups).map(([t, xs]) => `## ${t}\n\n` + xs.map(x => (x.h.note ? `${x.h.note}\n` : '') + `\n(${x.pdf ? 'صفحة ' + ar(x.pi + 1) : HL_NAMES[x.h.c]})`).join('\n\n')).join('\n\n');
  copyText(md);
};

// ================= API for pages.js =================
const metaTimers = {};
window.App = {
  toast,
  confirm: confirmBox,
  saveMeta: m => { const i = S.lib.findIndex(b => b.id === m.id); if (i >= 0) S.lib[i] = m; return Store.saveMeta(m); },
  saveMetaSoon: m => { clearTimeout(metaTimers[m.id]); metaTimers[m.id] = setTimeout(() => App.saveMeta(m), 4000); },
  noteBox, autoNote,
  setAutoNote: v => { SET.autoNote = v; saveSet(); },
};

// ================= START =================
(async function start() {
  syncBadge('connecting');
  Pages.init();
  route();
  await Store.init();
  Store.onLibrary(list => { S.lib = list.filter(b => b && b.id && b.type === 'book'); const v = document.body.dataset.view; if (v === 'library') renderLibrary(); else if (v === 'notes') renderNotes(); });
})();
}
