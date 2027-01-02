/* app.js — دفتري: library, reader with margin ink, notes */
{
const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ar = n => String(n).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[d]);
const now = () => Date.now();
const uidGen = () => Math.random().toString(36).slice(2, 10) + now().toString(36).slice(-4);
// keep equal to VERSION in sw.js: the "load update" button compares the two
const APP_VERSION = 'daftari-v21';
window.APP_BUILD = APP_VERSION;
// highlight colours and their meanings come from Prefs (editable in the settings page)
const hlIds = () => Prefs.colors().map(c => c.id);
// highlight styles: a marker band, a wavy line under the words, or a straight line under them.
// Each colour has its style (Prefs.style). A highlight's own u (true = straight, 'wave') wins: pen underlines and older ones.
const HSTYLES = [['mark', 'فسفوري'], ['wave', 'خط متعرج'], ['line', 'خط مستقيم']];
const styleOf = u => u === 'wave' ? 'wave' : u ? 'line' : 'mark';
const uOf = st => st === 'wave' ? 'wave' : st === 'line';
const effU = h => h.u ? h.u : uOf(Prefs.style(h.c));
// a little mark on a colour swatch showing how that colour draws
const swMark = c => { const s = Prefs.style(c); return s === 'mark' ? '' : `<svg class="swm" viewBox="0 0 24 24" aria-hidden="true"><path d="${s === 'wave' ? 'M5 13c1.2-2.4 2.3-2.4 3.5 0s2.3 2.4 3.5 0 2.3-2.4 3.5 0 2.3 2.4 3.5 0' : 'M5 13h14'}"/></svg>`; };
window.swMark = swMark;
const HS_ICON = {
  mark: '<svg viewBox="0 0 24 24"><rect class="hsb" x="3" y="8" width="18" height="8" rx="2"/><path d="M6 12h12" opacity=".55"/></svg>',
  wave: '<svg viewBox="0 0 24 24"><path d="M6 8h12" opacity=".45"/><path class="hsl" d="M3 16c1.5-2.6 3-2.6 4.5 0s3 2.6 4.5 0 3-2.6 4.5 0 3 2.6 4.5 0"/></svg>',
  line: '<svg viewBox="0 0 24 24"><path d="M6 8h12" opacity=".45"/><path class="hsl" d="M3 16h18"/></svg>',
};
window.HS_ICON = HS_ICON; window.HSTYLES = HSTYLES;
const firstColor = () => (Prefs.colors()[0] || { id: 'c1' }).id;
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
const S = { lib: [], filter: 'all', sf: 'all', folder: '', sel: null, q: '', meta: null, book: null, ann: null, annUpd: 0, sec: 0, ink: {}, inkUpd: {}, tool: 'hl', color: firstColor(), penColor: 1, undo: [], redo: [], penSeen: false, unsub: [], nBook: 'all', nColor: '', nTopic: '', nq: '' };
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
  document.body.dataset.view = ['library', 'notes', 'settings', 'read', 'pages'].includes(v) ? v : 'library';
  $('#reader').hidden = v !== 'read';
  $('#pager').hidden = v !== 'pages';
  sideActive();
  if (v === 'notes') renderNotes();
  if (v === 'library') renderLibrary();
  if (v === 'settings') renderSettings();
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
function kindOf(b) { return b.kind === 'nb' ? 'nb' : (b.fmt === 'pdf' || b.pages) ? 'pdf' : 'text'; }
function tileMeta(b) {
  const k = kindOf(b);
  if (k === 'nb') return 'دفتر · ' + ar((b.pages || []).length || 1) + ' صفحة';
  if (k === 'pdf') return 'PDF · ' + ar((b.pages || []).length || b.n || 0) + ' صفحة' + (b.pct > 0 ? ' · ' + pctText(b.pct) : '');
  return 'كتاب · ' + (b.pct >= 0.98 ? 'انتهيت' : b.pct > 0 ? 'قرأت ' + pctText(b.pct) : 'لم يبدأ');
}
const FOLDER_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7.5A1.5 1.5 0 0 1 4.5 6H9l2 2h8.5A1.5 1.5 0 0 1 21 9.5v8A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5z"/></svg>';
const inFolder = b => !!(b && b.folder && Prefs.folder(b.folder));
// a small cover peeking out of a folder
function miniCover(m) {
  if (m.cover && /^data:image\/(jpeg|png);base64,/.test(m.cover)) return `<i style="background-image:url('${m.cover}')"></i>`;
  let h = 0; for (const ch of (m.id || m.title)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `<i style="background:${m.builtin ? '#F3F1EC' : COVERS[h % COVERS.length][0]}"></i>`;
}
function folderArt(f, books) { return `<div class="fart" style="--fc:${f.color}"><span class="fback"></span><span class="fmini">${books.slice(0, 3).map(miniCover).join('')}</span><span class="ffront">${FOLDER_SVG}</span></div>`; }
function renderLibrary() {
  const books = allBooks();
  const q = S.q.trim();
  if (S.folder && !Prefs.folder(S.folder)) S.folder = '';
  const fold = S.sf === 'fav' ? null : (S.folder ? Prefs.folder(S.folder) : null);
  const byOpened = (a, b) => (b.opened || b.added || 0) - (a.opened || a.added || 0);
  let list = books.filter(b => (S.filter === 'all' || kindOf(b) === S.filter) && (S.sf !== 'fav' || b.fav));
  // inside a folder: its books; at the top level: the folders, then books in no folder (a search looks everywhere)
  if (fold) list = list.filter(b => b.folder === fold.id);
  else if (S.sf !== 'fav' && !q) list = list.filter(b => !inFolder(b));
  if (q) list = list.filter(b => (b.title + ' ' + (b.author || '')).includes(q));
  list.sort(byOpened);
  const fl = !fold && S.sf !== 'fav' && !q && S.filter === 'all' ? Prefs.folders() : [];
  $('#libTitle').innerHTML = S.sf === 'fav' ? 'المفضلة' : fold ? `<span class="fti" style="color:${fold.color}">${FOLDER_SVG}</span>${esc(fold.name)}` : 'المستندات';
  $('#libCrumb').hidden = !fold;
  $('#newBtn').lastChild.textContent = fold ? 'إضافة' : 'جديد';
  $('#selBtn').textContent = S.sel ? 'تم' : 'تحديد';
  $('#libraryView').classList.toggle('selecting', !!S.sel);
  const busy = S.busy ? `<div class="busy">${esc(S.busy)}</div>` : '';
  const star = '<svg class="favs" viewBox="0 0 24 24" aria-label="في المفضلة"><path d="M12 4l2.4 5 5.4.7-4 3.8 1 5.4L12 16.4 7.2 18.9l1-5.4-4-3.8 5.4-.7z"/></svg>';
  const check = id => S.sel ? `<span class="selck${S.sel.has(id) ? ' on' : ''}" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 12l4 4 8-9"/></svg></span>` : '';
  const empty = !list.length && !fl.length ? `<p class="lempty">${S.sf === 'fav' ? 'ما فيه شي في المفضلة بعد. من قائمة أي كتاب اختر «أضف للمفضلة».' : fold ? 'المجلد فاضي. اضغط «إضافة» لتستورد ملفاً فيه، أو انقل له كتباً من المستندات بزر «تحديد».' : q ? 'ما لقيت شي بهذا الاسم.' : 'ما فيه شي هنا بعد. اضغط «جديد» لتستورد كتاباً أو تبدأ دفتراً.'}</p>` : '';
  const ftiles = fl.map(f => { const fb = books.filter(b => b.folder === f.id).sort(byOpened); return `<div class="tile folder" data-fid="${esc(f.id)}">
      <button class="open" data-fopen="${esc(f.id)}" aria-label="افتح مجلد ${esc(f.name)}">${folderArt(f, fb)}</button>
      <div class="tinfo"><button class="tt" data-fmore="${esc(f.id)}" aria-label="خيارات ${esc(f.name)}"><span>${esc(f.name)}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10l5 5 5-5"/></svg></button>
        <span class="tsub">مجلد · ${ar(fb.length)} ${fb.length === 1 ? 'مستند' : 'مستندات'}</span></div>
    </div>`; }).join('');
  $('#books').innerHTML = busy + empty + ftiles + list.map(b => `<div class="tile book" data-id="${esc(b.id)}">
      <button class="open" data-open="${esc(b.id)}" aria-label="افتح ${esc(b.title)}">${coverHTML(b)}${b.fav ? star : ''}${b.builtin ? '' : check(b.id)}</button>
      <div class="tinfo">
        ${b.builtin ? `<span class="tt">${esc(b.title)}</span>` : `<button class="tt" data-more="${esc(b.id)}" aria-label="خيارات ${esc(b.title)}"><span>${esc(b.title)}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10l5 5 5-5"/></svg></button>`}
        <span class="tsub">${esc(tileMeta(b))}${(q || S.sf === 'fav') && inFolder(b) ? ' · ' + esc(Prefs.folder(b.folder).name) : ''}</span>
        ${kindOf(b) !== 'nb' ? `<span class="prog"><i style="width:${Math.round((b.pct || 0) * 100)}%"></i></span>` : ''}
      </div>
    </div>`).join('');
  const n = S.sel ? S.sel.size : 0;
  $('#selBar').hidden = !S.sel; $('#selN').textContent = n ? 'تم اختيار ' + ar(n) : 'اختر الكتب';
  $('#selMove').disabled = !n; $('#selFav').disabled = !n;
  sideCounts();
}
// ---------- folders ----------
function openFolder(id) { S.folder = id || ''; S.sf = 'all'; S.sel = null; if (document.body.dataset.view !== 'library') location.hash = 'library'; else { renderLibrary(); sideActive(); } window.scrollTo(0, 0); }
async function folderDialog(f, moving) {
  let color = f ? f.color : Prefs.FOLDER_COLORS[0];
  const p = modal(`<h3>${f ? 'تعديل المجلد' : 'مجلد جديد'}</h3>
    <div class="fprev" id="fPrev">${folderArt({ color }, moving || (f ? S.lib.filter(b => b.folder === f.id) : []))}</div>
    <label>اسم المجلد<input id="fName" value="${esc(f ? f.name : '')}" placeholder="مثلاً: القانون المدني"></label>
    <div class="fcolors" id="fCols" role="radiogroup" aria-label="لون المجلد">${Prefs.FOLDER_COLORS.map(c => `<button type="button" data-fc="${c}" style="background:${c}" aria-label="لون" aria-pressed="${c === color}"></button>`).join('')}</div>
    ${moving && moving.length ? `<p class="fhint">ينتقل له ${moving.length === 1 ? 'الكتاب المحدد' : ar(moving.length) + ' كتب محددة'}</p>` : ''}
    <div class="row"><button class="btn ghost" data-r="no">إلغاء</button><button class="btn" data-r="ok">${f ? 'حفظ' : 'إنشاء'}</button></div>`,
    box => ({ name: box.querySelector('#fName').value.trim(), color }));
  const cols = $('#fCols');
  cols.onclick = e => { const b = e.target.closest('[data-fc]'); if (!b) return; color = b.dataset.fc; cols.querySelectorAll('[data-fc]').forEach(x => x.setAttribute('aria-pressed', x === b)); $('#fPrev .fart').style.setProperty('--fc', color); };
  $('#fName').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('#mbox [data-r=ok]').click(); } };
  const r = await p;
  if (!r) return null;
  if (f) { Prefs.updateFolder(f.id, { name: r.name || f.name, color: r.color }); return f.id; }
  if (!r.name) { toast('اكتب اسم المجلد'); return null; }
  return Prefs.addFolder(r.name, r.color);
}
async function moveBooks(ids, fid) {
  const f = fid ? Prefs.folder(fid) : null;
  for (const id of ids) { const m = S.lib.find(b => b.id === id); if (!m || (m.folder || '') === (fid || '')) continue; if (fid) m.folder = fid; else delete m.folder; await App.saveMeta(m); }
  toast(f ? (ids.length === 1 ? 'نُقل إلى «' + f.name + '»' : 'نُقل ' + ar(ids.length) + ' كتب إلى «' + f.name + '»') : 'رجع للمستندات');
}
// choose where some books go: a folder, «no folder», or a new folder
function pickFolder(anchor, ids) {
  const cur = ids.length === 1 ? (S.lib.find(b => b.id === ids[0]) || {}).folder : null;
  const items = Prefs.folders().filter(f => f.id !== cur).map(f => ({ k: f.id, label: f.name, sub: ar(S.lib.filter(b => b.folder === f.id).length) + ' مستندات' }));
  if (ids.some(id => inFolder(S.lib.find(b => b.id === id)))) items.push({ k: '__out', label: 'بدون مجلد', sub: 'يرجع للمستندات' });
  items.push({ k: '__new', label: 'مجلد جديد…', sub: '' });
  anchorMenu(anchor, items, async k => {
    if (k === '__new') { const moving = S.lib.filter(b => ids.includes(b.id)); const id = await folderDialog(null, moving); if (!id) return; await moveBooks(ids, id); }
    else await moveBooks(ids, k === '__out' ? '' : k);
    S.sel = null; renderLibrary();
  });
  $('#legend').querySelectorAll('[data-mk]').forEach(b => { const f = Prefs.folder(b.dataset.mk); if (f) b.insertAdjacentHTML('afterbegin', `<span class="mfi" style="color:${f.color}">${FOLDER_SVG}</span>`); });
}
async function folderMenu(f) {
  const n = S.lib.filter(b => b.folder === f.id).length;
  const r = await modal(`<h3>${esc(f.name)}</h3><p>مجلد · ${ar(n)} ${n === 1 ? 'مستند' : 'مستندات'}</p>
    <button class="btn ghost wide" data-r="edit">تعديل الاسم واللون</button>
    <div class="row"><button class="btn danger" data-r="del">حذف المجلد</button><span style="flex:1"></span><button class="btn ghost" data-r="no">إغلاق</button></div>`);
  if (r === 'edit') { await folderDialog(f); renderLibrary(); return; }
  if (r === 'del') {
    const ok = await confirmBox('حذف مجلد «' + f.name + '»؟', n ? 'الكتب اللي فيه ما تنحذف، ترجع للمستندات.' : 'المجلد فاضي.', 'احذف المجلد', true);
    if (!ok) return;
    for (const m of S.lib.filter(b => b.folder === f.id)) { delete m.folder; await App.saveMeta(m); }
    if (S.folder === f.id) S.folder = '';
    Prefs.removeFolder(f.id); renderLibrary(); toast('حُذف المجلد');
  }
}
$('#libCrumb').onclick = () => openFolder('');
$('#selBtn').onclick = () => { S.sel = S.sel ? null : new Set(); renderLibrary(); };
$('#selMove').onclick = e => { if (S.sel && S.sel.size) pickFolder(e.currentTarget, [...S.sel]); };
$('#selFav').onclick = async () => { if (!S.sel || !S.sel.size) return; const ms = S.lib.filter(b => S.sel.has(b.id)); const on = !ms.every(m => m.fav); for (const m of ms) { m.fav = on || undefined; await App.saveMeta(m); } toast(on ? 'أُضيفت للمفضلة' : 'أُزيلت من المفضلة'); S.sel = null; renderLibrary(); };
$('#sideFAdd').onclick = async () => { const id = await folderDialog(null); if (id) openFolder(id); };
// "+ جديد": import a book or start a notebook
$('#newBtn').addEventListener('click', e => anchorMenu(e.currentTarget, [
  { k: 'imp', label: 'استيراد كتاب أو ملف PDF', sub: 'PDF · ePub · نص' },
  { k: 'nb', label: 'دفتر جديد', sub: 'صفحات فارغة للكتابة بالقلم' },
].concat(S.folder ? [] : [{ k: 'fold', label: 'مجلد جديد', sub: 'تجمع فيه عدداً من الكتب' }]), k => { if (k === 'imp') $('#file').click(); else if (k === 'fold') $('#sideFAdd').click(); else newNotebook(); }));
// a file added while a folder is open goes into it
const intoFolder = meta => { if (S.folder && Prefs.folder(S.folder) && document.body.dataset.view === 'library') meta.folder = S.folder; return meta; };
function anchorMenu(anchor, items, onPick) {
  const lg = $('#legend');
  if (!lg.hidden && lg._anchor === anchor) { lg.hidden = true; return; }
  lg._anchor = anchor;
  lg.innerHTML = items.map(it => `<button class="lgr mi" data-mk="${esc(it.k)}"><span><b>${esc(it.label)}</b>${it.sub ? `<small>${esc(it.sub)}</small>` : ''}</span></button>`).join('');
  placePop(lg, anchor);
  const off = ev => { if (!lg.contains(ev.target) && !anchor.contains(ev.target)) { lg.hidden = true; document.removeEventListener('pointerdown', off, true); } };
  setTimeout(() => document.addEventListener('pointerdown', off, true), 0);
  lg.onclick = ev => { const b = ev.target.closest('[data-mk]'); if (!b) return; lg.hidden = true; document.removeEventListener('pointerdown', off, true); onPick(b.dataset.mk); };
}
function placePop(lg, anchor) {
  lg.hidden = false;
  const r = anchor.getBoundingClientRect(), w = lg.offsetWidth, hgt = lg.offsetHeight;
  const left = Math.min(window.innerWidth - w - 8, Math.max(8, r.left + r.width / 2 - w / 2));
  let top = r.bottom + 8; if (top + hgt > window.innerHeight - 8) top = Math.max(8, r.top - hgt - 8);
  lg.style.left = left + 'px'; lg.style.top = top + 'px';
}

// ---------- sidebar ----------
function sideActive() {
  const v = document.body.dataset.view;
  $$('#side .sn').forEach(a => {
    const on = a.dataset.v === v && (v !== 'library' || ((a.dataset.sf || 'all') === (S.sf || 'all') && !(S.folder && S.sf !== 'fav'))) && !(v === 'notes' && S.nTopic);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  $$('#sideFolders [data-sfold]').forEach(a => { if (v === 'library' && S.sf !== 'fav' && S.folder === a.dataset.sfold) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  $$('#sideTopics [data-st]').forEach(a => { if (v === 'notes' && S.nTopic === a.dataset.st) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  const sq = $('#sideQ'); if (sq && document.activeElement !== sq) sq.value = v === 'notes' ? (S.nq || '') : (S.q || '');
}
let sideT = null, sideStats = { notes: 0, tc: {} };
function sideCounts() {
  const books = S.lib.filter(b => b && b.id);
  $('#cntDocs').textContent = ar(books.length + 1);
  const fav = books.filter(b => b.fav).length; $('#cntFav').textContent = fav ? ar(fav) : '';
  clearTimeout(sideT);
  sideT = setTimeout(async () => {
    try {
      const anns = await Store.allAnns(); let n = 0; const tc = {};
      anns.forEach(a => { (a.hl || []).forEach(h => { n++; if (h.tp) tc[h.tp] = (tc[h.tp] || 0) + 1; }); (a.pn || []).forEach(p => { n++; if (p.tp) tc[p.tp] = (tc[p.tp] || 0) + 1; }); });
      sideStats = { notes: n, tc };
    } catch (e) { /* counts are optional */ }
    renderSide();
  }, 300);
}
function renderSide() {
  $('#cntNotes').textContent = sideStats.notes ? ar(sideStats.notes) : '';
  $('#sideFolders').innerHTML = Prefs.folders().map(f => { const n = S.lib.filter(b => b.folder === f.id).length; return `<a class="st sf" href="#library" data-sfold="${esc(f.id)}"><span class="sfi" style="color:${f.color}">${FOLDER_SVG}</span><span class="stn">${esc(f.name)}</span><em>${n ? ar(n) : ''}</em></a>`; }).join('');
  const tps = Prefs.topics();
  $('#sideTopics').innerHTML = tps.map(t => `<a class="st" href="#notes" data-st="${esc(t.id)}"><span class="tpi" aria-hidden="true">#</span><span class="stn">${esc(t.name)}</span><em>${sideStats.tc[t.id] ? ar(sideStats.tc[t.id]) : ''}</em></a>`).join('');
  sideActive();
}
$('#side').addEventListener('click', e => {
  const st = e.target.closest('[data-st]');
  if (st) { S.nTopic = st.dataset.st; S.nBook = 'all'; S.nColor = ''; if (document.body.dataset.view === 'notes') { e.preventDefault(); renderNotes(); sideActive(); } return; }
  const sfo = e.target.closest('[data-sfold]'); if (sfo) { e.preventDefault(); openFolder(sfo.dataset.sfold); return; }
  const sn = e.target.closest('.sn[data-v]');
  if (sn) {
    if (sn.dataset.v === 'library') { S.sf = sn.dataset.sf || 'all'; S.folder = ''; S.sel = null; if (document.body.dataset.view === 'library') { e.preventDefault(); renderLibrary(); sideActive(); } }
    if (sn.dataset.v === 'notes') { S.nTopic = ''; if (document.body.dataset.view === 'notes') { e.preventDefault(); renderNotes(); sideActive(); } }
  }
});
$('#sideQ').addEventListener('input', e => {
  const v = e.target.value;
  if (document.body.dataset.view === 'notes') { S.nq = v; $('#nq').value = v; renderNotes(); }
  else { S.q = v; $('#q').value = v; if (document.body.dataset.view !== 'library') location.hash = 'library'; else renderLibrary(); }
});
Prefs.onChange(() => { renderSide(); if (document.body.dataset.view === 'library') renderLibrary(); });

$('#books').addEventListener('click', e => {
  const fo = e.target.closest('[data-fopen]'); if (fo) { openFolder(fo.dataset.fopen); return; }
  const fm = e.target.closest('[data-fmore]'); if (fm) { const f = Prefs.folder(fm.dataset.fmore); if (f) folderMenu(f); return; }
  const o = e.target.closest('[data-open]');
  if (o && S.sel) { const id = o.dataset.open; if (allBooks().find(b => b.id === id && !b.builtin)) { if (S.sel.has(id)) S.sel.delete(id); else S.sel.add(id); renderLibrary(); } return; }
  if (o) { const m = allBooks().find(b => b.id === o.dataset.open); if (m) openBook(m); return; }
  const mo = e.target.closest('[data-more]'); if (mo) bookMenu(allBooks().find(b => b.id === mo.dataset.more));
});
$('#filters').addEventListener('click', e => { const c = e.target.closest('.chip'); if (!c) return; S.filter = c.dataset.f; $$('#filters .chip').forEach(x => x.setAttribute('aria-pressed', x === c)); renderLibrary(); });
$('#q').addEventListener('input', e => { S.q = e.target.value; renderLibrary(); });

async function bookMenu(m) {
  if (!m) return;
  const r = await modal(`<h3>${esc(m.title)}</h3>
    <label>العنوان<input id="mt" value="${esc(m.title)}"></label>
    <label>المؤلف<input id="ma" value="${esc(m.author || '')}"></label>
    <button class="btn ghost wide" data-r="fav">${m.fav ? 'أزل من المفضلة' : 'أضف للمفضلة'}</button>
    <button class="btn ghost wide" data-r="fold">${inFolder(m) ? 'في مجلد «' + esc(Prefs.folder(m.folder).name) + '» · نقل' : 'نقل إلى مجلد'}</button>
    <div class="row"><button class="btn danger" data-r="del">حذف الكتاب</button><span style="flex:1"></span><button class="btn ghost" data-r="no">إلغاء</button><button class="btn" data-r="ok">حفظ</button></div>`,
    box => ({ t: box.querySelector('#mt').value.trim(), a: box.querySelector('#ma').value.trim() }));
  if (r === 'fold') { const t = document.querySelector(`.tile[data-id="${CSS.escape(m.id)}"] .tt`) || $('#newBtn'); pickFolder(t, [m.id]); return; }
  if (r === 'fav') { m.fav = !m.fav || undefined; await App.saveMeta(m); renderLibrary(); toast(m.fav ? 'أُضيف للمفضلة' : 'أُزيل من المفضلة'); return; }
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
      intoFolder(meta); await Store.saveMeta(meta);
      if (!S.lib.some(b => b.id === id)) S.lib.push(meta);
      toast('أُضيف «' + book.title + '»');
    } catch (err) { toast((err && err.message) || 'تعذر استيراد الملف'); }
  }
  S.busy = null; renderLibrary();
});

async function importPdf(f) {
  const { meta } = await Pages.importPdf(f);
  const had = S.lib.find(b => b.id === meta.id);
  if (had) {
    // the same book is already in the library (from another device): keep the file here and link it to its notes
    if (!(await Store.iget('books', meta.id))) { await Store.iput('books', meta.id, f); toast('ربطت الملف بكتاب «' + had.title + '» على هذا الجهاز، وحواشيك معه'); kickUploads(); }
    else toast('«' + had.title + '» موجود في مكتبتك');
    return;
  }
  let up = f;
  if (Store.mode === 'cloud' && window.Compress && f.size >= Compress.MIN_SIZE) {
    try {
      const c = await Compress.pdf(f, (i, n) => { if (i % 5 === 0 || i === n) { S.busy = 'أضغط «' + meta.title + '» قبل رفعه: صفحة ' + ar(i) + ' من ' + ar(n); renderLibrary(); } });
      if (c) { up = c; meta.csize = c.size; }
    } catch (err) { /* upload the original */ }
  }
  S.busy = 'أحفظ «' + meta.title + '» في حسابك…'; renderLibrary();
  try { meta.assets = await Store.putPdf(meta.id, f, (i, n) => { if (n > 1) { S.busy = 'أرفع «' + meta.title + '»: الجزء ' + ar(i) + ' من ' + ar(n); renderLibrary(); } }, false, up); }
  catch (err) { meta.assets = null; toast('حُفظ الملف على هذا الجهاز فقط، لأني لم أستطع رفعه إلى حسابك الآن'); }
  if (up !== f) toast('ضغطت «' + meta.title + '» من ' + ar(Math.round(f.size / 1048576)) + ' إلى ' + ar(Math.round(up.size / 1048576)) + ' ميغابايت قبل رفعه');
  intoFolder(meta); await Store.saveMeta(meta);
  if (!S.lib.some(b => b.id === meta.id)) S.lib.push(meta);
  toast('أُضيف «' + meta.title + '»، ' + ar(meta.pages.length) + ' صفحة');
}
// a book whose file is not in the account: pick the same PDF from this device or iCloud Drive
function linkFile(meta) {
  const m = $('#modal'), box = $('#mbox');
  box.innerHTML = `<h3>ملف «${esc(meta.title)}» مو على هذا الجهاز</h3>
    <p>الملف ما وصل لحسابك بعد. إذا عندك نسخة منه هنا أو في iCloud Drive، اختره وأربطه بالكتاب، وتلقى تظليلاتك وحواشيك عليه.</p>
    <p>أو افتح دفتري على الجهاز اللي استوردته منه وهو متصل، ويرتفع لحسابك لحاله.</p>
    <div class="row"><button class="btn ghost" data-l="no">لاحقاً</button><button class="btn" data-l="pick">اختر الملف</button></div>`;
  m.hidden = false;
  const close = () => { m.hidden = true; box.innerHTML = ''; };
  m.onclick = e => { if (e.target === m) close(); };
  box.querySelector('[data-l="no"]').onclick = close;
  box.querySelector('[data-l="pick"]').onclick = () => {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.pdf,application/pdf';
    inp.onchange = async () => {
      const f = inp.files && inp.files[0]; if (!f) return;
      close(); S.busy = 'أتحقق من الملف…'; renderLibrary();
      try {
        const { meta: got } = await Pages.importPdf(f);
        if (got.id !== meta.id) { toast('هذا ملف مختلف عن «' + meta.title + '»، اختر نفس الملف اللي استوردته أول مرة'); return; }
        await Store.iput('books', meta.id, f);
        toast('ربطت الملف، وهذي حواشيك عليه');
        S.busy = null; renderLibrary(); kickUploads();
        openBook(meta);
      } catch (err) { toast('ما قدرت أقرأ الملف'); }
      finally { if (S.busy) { S.busy = null; renderLibrary(); } }
    };
    inp.click();
  };
}
function kickUploads() {
  if (Store.mode !== 'cloud') return;
  Store.uploadMissing(S.lib.slice(), m => App.saveMeta(m), (busy, note) => {
    S.busy = busy ? ar(busy) : ''; if (document.body.dataset.view === 'library') renderLibrary();
    if (note) toast(ar(note));
  });
}
async function newNotebook() {
  const tpls = Pages.TPL;
  const r = await modal(`<h3>دفتر جديد</h3><label>اسم الدفتر<input id="nbt" placeholder="مثلاً: ملخص نظام المعاملات المدنية"></label>
    <div style="display:flex;flex-direction:column;gap:6px;font-size:14px">الصفحات<div class="tplpick" id="nbs">${Object.entries(tpls).map(([k, v]) => `<button type="button" data-t="${k}" aria-pressed="${k === 'lined'}"><span class="tplpg tpl-${k}"></span><b>${v}</b></button>`).join('')}</div></div>
    <div class="row"><button class="btn ghost" data-r="no">إلغاء</button><button class="btn" data-r="ok">أنشئ الدفتر</button></div>`,
    box => ({ t: box.querySelector('#nbt').value.trim() || 'دفتر جديد', tpl: (box.querySelector('#nbs [aria-pressed=true]') || {}).dataset?.t || 'lined' }));
  if (!r) return;
  const meta = intoFolder(Pages.newNotebook(r.t, r.tpl));
  await Store.saveMeta(meta); S.lib.push(meta); renderLibrary(); openBook(meta);
}
document.addEventListener('click', e => { const b = e.target.closest('#nbs [data-t]'); if (b) document.querySelectorAll('#nbs button').forEach(x => x.setAttribute('aria-pressed', x === b)); });

// ================= READER =================
const text = $('#text'), margin = $('#margin'), inkSvg = $('#ink'), scroller = $('#rscroll'), pop = $('#pop');
async function openBook(meta) {
  if (meta.fmt === 'pdf' || meta.kind === 'nb') {
    S.pagesOpen = true; location.hash = 'pages';
    try { await Pages.open(meta); } catch (err) { location.hash = 'library'; if (err && err.code === 'missing') linkFile(meta); else toast((err && err.message) || 'تعذر فتح الملف'); }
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
// every highlight in a book is numbered 1, 2, 3… in the order it was made
// Highlights linked together are one note: they share a number, a comment and a topic.
// Members share g (older data: joined through ln).
const byTs = (a, b) => (a.ts || 0) - (b.ts || 0) || String(a.id).localeCompare(String(b.id));
function groupIndex(list) {
  const up = new Map(); const find = x => { while (up.get(x) !== x) { up.set(x, up.get(up.get(x))); x = up.get(x); } return x; };
  const join = (x, y) => { const rx = find(x), ry = find(y); if (rx !== ry) up.set(rx, ry); };
  const items = list || []; const ids = new Set(items.map(h => h.id));
  items.forEach(h => up.set(h.id, h.id));
  items.forEach(h => { if (h.g) { const key = 'g:' + h.g; if (!up.has(key)) up.set(key, key); join(h.id, key); } (h.ln || []).forEach(l => { if (ids.has(l)) join(h.id, l); }); });
  const mem = new Map(); items.slice().sort(byTs).forEach(h => { const r = find(h.id); if (!mem.has(r)) mem.set(r, []); mem.get(r).push(h.id); });
  return { root: id => find(id), members: id => (up.has(id) ? mem.get(find(id)) : null) || [id] };
}
function numberMap(list) { const G = groupIndex(list); const map = {}, byRoot = {}; let n = 0; (list || []).slice().sort(byTs).forEach(h => { const r = G.root(h.id); if (!byRoot[r]) byRoot[r] = ++n; map[h.id] = byRoot[r]; }); return map; }
// what changes when a note is saved: its group (links = the other members wanted, or undefined when unchanged) and the shared comment and topic
function planGroup(list, id, note, tp, links) {
  const byId = new Map((list || []).map(x => [x.id, Object.assign({}, x)]));
  const out = {}; const set = (x, patch) => { Object.assign(x, patch); out[x.id] = Object.assign(out[x.id] || {}, patch); };
  const me = byId.get(id); if (!me) return out;
  if (links) {
    const old = groupIndex([...byId.values()]).members(id).filter(z => z !== id);
    const want = links.filter(z => z !== id && byId.has(z));
    if (old.length !== want.length || !want.every(z => old.includes(z))) {
      for (const x of byId.values()) if (x.ln && x.ln.includes(id)) set(x, { ln: x.ln.filter(z => z !== id) });
      set(me, { g: undefined, ln: undefined });
      const rest = old.filter(z => byId.has(z));
      if (rest.length > 1) { const g0 = byId.get(rest[0]).g || rest[0]; rest.forEach(z => { const x = byId.get(z); if (x.g !== g0) set(x, { g: g0 }); }); }
      if (want.length) {
        const G = groupIndex([...byId.values()]); const all = new Set();
        want.forEach(z => G.members(z).forEach(m => all.add(m)));
        const first = [...all].map(z => byId.get(z)).sort(byTs)[0]; const g = first.g || first.id;
        all.forEach(z => { const x = byId.get(z); if (x.g !== g) set(x, { g }); });
        set(me, { g });
      }
    }
  }
  groupIndex([...byId.values()]).members(id).forEach(z => { const x = byId.get(z); if ((x.note || undefined) !== note || (x.tp || undefined) !== tp) set(x, { note, tp }); });
  set(me, { note, tp });
  return out;
}
function noteNumbers() { return numberMap(S.ann.hl); }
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
      html += `<mark class="hlm${(eu => eu === 'wave' ? ' w' : eu ? ' u' : '')(effU(top))}${top === live ? ' live' : ''}" style="--hb:${Prefs.fill(top.c)};--hc:${Prefs.hex(top.c)}" data-h="${esc(top.id)}">${seg}</mark>`;
      const ends = cover.filter(r => r.h !== live && r.h.b2 === i && r.z === z && nums[r.h.id]);
      ends.forEach(r => { html += `<sup class="nb${r.h.note || r.h.tp || r.h.g || (r.h.ln && r.h.ln.length) ? ' full' : ''}" data-h="${esc(r.h.id)}">${ar(nums[r.h.id])}</sup>`; });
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
  if (!hlIds().includes(S.color)) S.color = firstColor();
  const pen = S.tool === 'pen' && !paged();
  $('#colors').innerHTML = pen
    ? [1, 2, 3].map(k => `<button class="sw" data-c="${k}" style="background:${PEN_VARS[k]}" aria-label="لون القلم" title="لون القلم" aria-pressed="${S.penColor === k}"></button>`).join('')
    : Prefs.colors().map(c => `<button class="sw" data-c="${esc(c.id)}" style="background:${c.hex}" aria-label="${esc(c.name)}" title="${esc(c.name)}" aria-pressed="${S.color === c.id}">${swMark(c.id)}</button>`).join('');
  $('#colors').style.visibility = (S.tool === 'read' || S.tool === 'erase') ? 'hidden' : 'visible';
  // the chosen colour's meaning, always in view while highlighting; tap it for all of them
  const cm = $('#cMean'); cm.hidden = pen || S.tool === 'read' || S.tool === 'erase';
  cm.innerHTML = `<i style="background:${Prefs.hex(S.color)}"></i>${esc(Prefs.name(S.color) || 'بدون معنى')}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10l5 5 5-5"/></svg>`;
  $$('#tools [data-tool]').forEach(b => b.style.setProperty('--tipc', b.dataset.tool === 'pen' && !paged() ? PEN_VARS[S.penColor] : Prefs.hex(S.color)));
}
function setTool(t) { S.tool = t; $$('#tools [data-tool]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tool === t)); renderColors(); tooling(); }
function tooling() { $('#reader').classList.toggle('tooling', S.tool !== 'read' && (S.penSeen || matchMedia('(pointer:fine)').matches)); }
$('#tools').addEventListener('click', e => { const b = e.target.closest('[data-tool]'); if (b) setTool(b.dataset.tool); const c = e.target.closest('.sw'); if (c) { if (S.tool === 'pen' && !paged()) S.penColor = +c.dataset.c; else S.color = c.dataset.c; renderColors(); } });
$('#cMean').addEventListener('click', e => colorLegend(e.currentTarget, S.color, id => { S.color = id; renderColors(); }));

// ---------- colour legend: every colour with its meaning, pick one ----------
function colorLegend(anchor, current, onPick) {
  const lg = $('#legend');
  if (!lg.hidden && lg._anchor === anchor) { lg.hidden = true; return; }
  lg._anchor = anchor;
  lg.innerHTML = `<div class="lgh">ماذا يعني كل لون</div>${Prefs.colors().map(c => `<button class="lgr" data-lc="${esc(c.id)}" aria-pressed="${c.id === Prefs.cid(current)}"><i style="background:${c.hex}">${swMark(c.id)}</i><span>${esc(c.name)}</span></button>`).join('')}<a class="lge" href="#settings">عدّل الألوان ومعانيها</a>`;
  lg.hidden = false;
  const r = anchor.getBoundingClientRect(), w = lg.offsetWidth, hgt = lg.offsetHeight;
  let left = Math.min(window.innerWidth - w - 8, Math.max(8, r.left + r.width / 2 - w / 2));
  let top = r.bottom + 8; if (top + hgt > window.innerHeight - 8) top = Math.max(8, r.top - hgt - 8);
  lg.style.left = left + 'px'; lg.style.top = top + 'px';
  const off = ev => { if (!lg.contains(ev.target) && ev.target !== anchor && !anchor.contains(ev.target)) { lg.hidden = true; document.removeEventListener('pointerdown', off, true); } };
  setTimeout(() => document.addEventListener('pointerdown', off, true), 0);
  lg.onclick = ev => {
    const b = ev.target.closest('[data-lc]');
    if (b) { onPick(b.dataset.lc); lg.hidden = true; document.removeEventListener('pointerdown', off, true); return; }
    if (ev.target.closest('.lge')) { lg.hidden = true; document.removeEventListener('pointerdown', off, true); }
  };
}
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
    const prev = d.live; d.live = { id: 'live', s: S.sec, ...sn, c: S.color, u: S.tool === 'pen' ? true : undefined };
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
    showPop(`${Prefs.colors().map(c => `<button class="sw" data-sel="${esc(c.id)}" style="background:${c.hex}" aria-label="ظلّل: ${esc(c.name)}" title="${esc(c.name)}"></button>`).join('')}<button class="t" data-sel="copy">نسخ</button>`, rect.left + rect.width / 2, rect.bottom + 8, true);
    pop.onclick = ev => {
      const b = ev.target.closest('[data-sel]'); if (!b) return;
      if (b.dataset.sel === 'copy') { copyText(String(sel)); hidePop(); return; }
      const sn = snap(a.b, a.o, z.b, z.o); const h = Object.assign({ id: uidGen(), s: S.sec, c: b.dataset.sel, ts: now() }, sn); h.text = textOf(h);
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
    <div class="nbtp"><label for="nbTp">الموضوع</label><select id="nbTp"><option value="">بدون موضوع</option>${Prefs.topics().map(t => `<option value="${esc(t.id)}"${t.id === o.topic ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}<option value="__new">+ موضوع جديد…</option></select><input id="nbTpNew" type="text" placeholder="اكتب اسم الموضوع" hidden></div>
    ${o.links ? `<div class="nbln"><span class="nbll">معها في الحاشية</span><span class="nblc" id="nbLc"></span><button class="nbadd" id="nbLadd" type="button">+ ضمّها لحاشية</button></div><div class="nbpick" id="nbPick" hidden></div>` : ''}
    <div class="nbr">${o.value && o.onDelete ? '<button class="btn ghost" data-nb="del">احذف الملاحظة</button>' : ''}<span style="flex:1"></span>${o.onMore ? '<button class="btn ghost" data-nb="more">أكمل التحديد</button>' : ''}<button class="btn ghost" data-nb="skip">${o.fresh ? 'تخطَّ' : 'إلغاء'}</button><button class="btn" data-nb="ok">حفظ</button></div>`;
  b.hidden = false;
  const w = b.offsetWidth, h = b.offsetHeight, vh = (window.visualViewport ? visualViewport.height : window.innerHeight);
  const left = Math.max(8, Math.min(window.innerWidth - w - 8, o.x - w / 2));
  let top = o.y + 18; if (top + h > vh - 8 || o.y > vh * 0.5) top = Math.max(8, o.y - h - 24);
  b.style.left = left + 'px'; b.style.top = top + 'px';
  const t = $('#nbT');
  try { t.focus({ preventScroll: true }); } catch (e) { t.focus(); }
  const original = (o.value || '').trim(), origTopic = o.topic || '';
  const origLinks = o.links ? (o.links.value || []).slice() : []; let links = origLinks.slice();
  const optById = {}; if (o.links) o.links.options.forEach(q => { optById[q.id] = q; });
  const drawLinks = () => {
    const lc = $('#nbLc'); if (!lc) return;
    links = links.filter(id => optById[id]);
    lc.innerHTML = links.length ? links.map(id => `<span class="lchip"><button type="button" data-lgo="${esc(id)}" title="اذهب إليها">${esc(optById[id].short || ar(optById[id].n))}</button><button type="button" data-lrm="${esc(id)}" aria-label="أزل الربط"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></span>`).join('') : '<span class="nbln0">لا شيء</span>';
  };
  drawLinks();
  const tpSel = $('#nbTp'), tpNew = $('#nbTpNew');
  tpSel.onchange = () => { const isNew = tpSel.value === '__new'; tpNew.hidden = !isNew; if (isNew) tpNew.focus(); };
  tpNew.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); t.focus(); } };
  const close = save => {
    if (nbClose !== close) return;
    nbClose = null; document.removeEventListener('pointerdown', outside, true);
    const v = t.value.trim();
    let topic = tpSel.value;
    if (topic === '__new') topic = tpNew.value.trim() ? Prefs.addTopic(tpNew.value) : origTopic;
    b.hidden = true; b.innerHTML = '';
    const linksChanged = JSON.stringify(links) !== JSON.stringify(origLinks);
    if (save && (v !== original || topic !== origTopic || linksChanged)) o.onSave(v, { topic, links: o.links ? links : undefined });
  };
  const outside = e => { if (!b.contains(e.target)) close(true); };
  setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
  b.onclick = e => {
    const lad = e.target.closest('#nbLadd');
    if (lad) {
      const pk = $('#nbPick'); if (!pk.hidden) { pk.hidden = true; return; }
      const have = new Set(links.map(id => optById[id] && optById[id].n)); const seen = new Set();
      const opts = o.links.options.filter(q => { if (have.has(q.n) || seen.has(q.n)) return false; seen.add(q.n); return true; });
      pk.innerHTML = opts.length ? opts.map(q => `<button type="button" class="pkr" data-lpick="${esc(q.id)}"><b>${ar(q.n)}</b><span>${esc(q.label || '')}</span></button>`).join('') : '<p class="pk0">ما فيه حواشي ثانية في هذا الكتاب بعد.</p>';
      pk.hidden = false; return;
    }
    const lp = e.target.closest('[data-lpick]');
    if (lp) {
      // joining a note takes all its highlights, and its comment and topic when this one has none
      const q = optById[lp.dataset.lpick]; o.links.options.filter(z => z.n === q.n && !links.includes(z.id)).forEach(z => links.push(z.id));
      if (!t.value.trim() && q.note) t.value = q.note;
      if (!tpSel.value && q.tp && [...tpSel.options].some(op => op.value === q.tp)) tpSel.value = q.tp;
      $('#nbPick').hidden = true; drawLinks(); return;
    }
    const lr = e.target.closest('[data-lrm]'); if (lr) { links = links.filter(id => id !== lr.dataset.lrm); drawLinks(); return; }
    const lg = e.target.closest('[data-lgo]'); if (lg) { close(true); if (o.onGo) o.onGo(lg.dataset.lgo); return; }
    const a = e.target.closest('[data-nb]'); if (!a) return;
    if (a.dataset.nb === 'ok') close(true);
    else if (a.dataset.nb === 'skip') close(false);
    else if (a.dataset.nb === 'more') { close(true); o.onMore(); }
    else if (a.dataset.nb === 'del') { close(false); o.onDelete(); }
  };
  t.onkeydown = e => { if (e.key === 'Escape') close(false); if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) close(true); };
  nbClose = close;
  return {};
}
// a picture of a highlighted passage, drawn like the page it came from
const snapCache = new Map();
function textSnap(text, c, u, dir) {
  const key = [text, Prefs.hex(c), u, dir].join('|'); if (snapCache.has(key)) return snapCache.get(key);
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
  const hx = Prefs.hex(c), rr = parseInt(hx.slice(1, 3), 16), gg = parseInt(hx.slice(3, 5), 16), bb = parseInt(hx.slice(5, 7), 16);
  const bgc = `rgb(${Math.round(255 - (255 - rr) * 0.38)},${Math.round(255 - (255 - gg) * 0.38)},${Math.round(255 - (255 - bb) * 0.38)})`;
  lines.forEach((l, i) => {
    const y = pad + i * lh + lh / 2, w = ctx.measureText(l).width, x = ctx.direction === 'rtl' ? Wd - pad : pad, left = ctx.direction === 'rtl' ? x - w : x;
    if (!u) { ctx.fillStyle = bgc; ctx.fillRect(left - 2, y - fs * 0.78, w + 4, fs * 1.56); }
    ctx.fillStyle = '#0D0D0D'; ctx.fillText(l, x, y);
    if (u === 'wave') { ctx.strokeStyle = hx; ctx.lineWidth = 1.6; ctx.beginPath(); const yy = y + fs * 0.8; for (let px = 0; px <= w; px += 1) { const yv = yy + Math.sin(px / 4.2) * 2.2; if (px === 0) ctx.moveTo(left + px, yv); else ctx.lineTo(left + px, yv); } ctx.stroke(); }
    else if (u) { ctx.fillStyle = hx; ctx.fillRect(left, y + fs * 0.72, w, 2.4); }
  });
  const url = cv.toDataURL('image/png'); snapCache.set(key, url); snapW.set(url, Wd); return url;
}
const snapW = new Map();
const snapWAttr = u => snapW.has(u) ? ` width="${snapW.get(u)}"` : '';
function openHlNote(h, x, y, fresh) {
  const setNote = (v, ex) => {
    const cur = S.ann.hl.find(z => z.id === h.id); if (!cur) return;
    const tp = ex ? (ex.topic || undefined) : cur.tp;
    const plan = planGroup(S.ann.hl, h.id, v || undefined, tp, ex && ex.links ? ex.links : undefined);
    const removed = S.ann.hl.filter(z => plan[z.id]);
    const added = removed.map(z => Object.assign({}, z, plan[z.id], z.id === h.id ? { ts: z.ts || now() } : {}));
    if (added.length) hlOp(added, removed);
    if (v || tp) toast(tp && Prefs.topic(tp) ? 'حُفظت في الحواشي، ضمن «' + Prefs.topic(tp).name + '»' : 'حُفظت الملاحظة في الحواشي');
  };
  const nm = Prefs.name(h.c);
  const nums = noteNumbers(); const n = nums[h.id];
  const G = groupIndex(S.ann.hl);
  const options = S.ann.hl.filter(z => z.id !== h.id && nums[z.id]).sort((a, b) => nums[a.id] - nums[b.id] || byTs(a, b)).map(z => ({ id: z.id, n: nums[z.id], label: (z.text || textOf(z) || '').slice(0, 60), short: '«' + (z.text || textOf(z) || '').slice(0, 18).trim() + '…»', note: z.note, tp: z.tp }));
  noteBox({ x, y, fresh, image: textSnap(h.text || textOf(h), h.c, effU(h), S.book && S.book.dir), value: h.note, topic: h.tp, title: (n ? 'حاشية ' + ar(n) + ' · ' : '') + (nm || 'ملاحظة'),
    links: { value: G.members(h.id).filter(z => z !== h.id), options }, onGo: goToHl, onSave: setNote, onDelete: () => setNote('') });
}
// jump to a highlight in the open book and make it blink
async function goToHl(id) {
  const h = S.ann.hl.find(z => z.id === id); if (!h) return;
  if (h.s !== S.sec || paged()) await renderSection(h.s, h.b1);
  setTimeout(() => {
    const m = text.querySelector(`mark[data-h="${CSS.escape(id)}"]`); if (!m) return;
    if (!paged()) m.scrollIntoView({ block: 'center' });
    text.querySelectorAll(`mark[data-h="${CSS.escape(id)}"]`).forEach(x => { x.classList.add('flash'); setTimeout(() => x.classList.remove('flash'), 1600); });
  }, 120);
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
  const html = `${Prefs.colors().map(c => `<button class="sw" data-k="${esc(c.id)}" style="background:${c.hex}" aria-label="${esc(c.name)}" title="${esc(c.name)}" aria-pressed="${Prefs.cid(h.c) === c.id}"></button>`).join('')}
    <button class="t hi" data-a="note">${h.note ? 'الملاحظة' : 'ملاحظة'}</button><button class="t" data-a="copy">نسخ</button><button class="t" data-a="del">حذف</button>`;
  showPop(html, x, y);
  pop.onclick = e => {
    const k = e.target.closest('[data-k]'); const a = e.target.closest('[data-a]');
    if (k) { const old = Object.assign({}, h); const nw = Object.assign({}, h, { c: k.dataset.k }); hlOp([nw], [old]); hidePop(); return; }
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
function strokeAbs(st, mRect, blockTops) {
  const top = blockTops[st.a]; if (top == null) return null;
  const out = []; const p = st.p;
  for (let i = 0; i < p.length; i += 3) {
    const pr = p[i + 2] / 100;
    out.push({ x: p[i] / 1000 * mRect.width, y: top + p[i + 1] / 100 * fsPx(), p: Math.max(0.05, pr) });
  }
  return out;
}
function blockTopsRel() {
  const mr = margin.getBoundingClientRect(); const tops = {};
  text.querySelectorAll('.b').forEach(el => { tops[+el.dataset.b] = el.getBoundingClientRect().top - mr.top; });
  return { tops, mr };
}
// pen strokes in the margin: px size of the line at normal pressure
const MARGIN_PEN = 2.9, MARGIN_HL = 14;
function inkPathD(st, pts) {
  const P3 = pts.map(q => [q.x, q.y, q.p]);
  return st.k === 'hl' ? Ink.linePath(P3) : Ink.penPath(P3, MARGIN_PEN, { simulate: Ink.simulated(st.p), live: st.live });
}
function inkPath(st, mr, tops) {
  const pts = strokeAbs(st, mr, tops); if (!pts) return '';
  if (st.k === 'hl') return `<path d="${inkPathD(st, pts)}" fill="none" stroke="${Prefs.hex(st.c)}" stroke-width="${MARGIN_HL}" stroke-linecap="round" stroke-linejoin="round" opacity=".38" data-s="${esc(st.id)}"/>`;
  return `<path d="${inkPathD(st, pts)}" fill="${PEN_VARS[st.c] || PEN_VARS[1]}" data-s="${esc(st.id)}"/>`;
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
  const k = S.tool === 'hl' ? 'hl' : 'pen';
  S.mdrag = { id: e.pointerId, a: +anchor.dataset.b, atop, mr, p: [], live: [], k, c: k === 'hl' ? S.color : S.penColor };
  // the stroke being drawn lives in one path element that is only re-shaped, never rebuilt
  let lp = inkSvg.querySelector('#livePath'); if (!lp) { lp = document.createElementNS('http://www.w3.org/2000/svg', 'path'); lp.id = 'livePath'; inkSvg.appendChild(lp); }
  if (k === 'hl') { lp.setAttribute('fill', 'none'); lp.setAttribute('stroke', Prefs.hex(S.mdrag.c)); lp.setAttribute('stroke-width', MARGIN_HL); lp.setAttribute('stroke-linecap', 'round'); lp.setAttribute('stroke-linejoin', 'round'); lp.setAttribute('opacity', '.38'); }
  else { lp.setAttribute('fill', PEN_VARS[S.mdrag.c] || PEN_VARS[1]); lp.removeAttribute('stroke'); lp.removeAttribute('opacity'); }
  lp.setAttribute('d', '');
  addPts(e);
});
function addPts(e) {
  const d = S.mdrag; const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
  for (const ev of (evs.length ? evs : [e])) {
    const pr = ev.pointerType === 'pen' ? (ev.pressure || 0.5) : 0.5;
    d.p.push(Math.round((ev.clientX - d.mr.left) / d.mr.width * 1000), Math.round((ev.clientY - d.atop) / fsPx() * 100), Math.round(pr * 100));
    d.live.push([ev.clientX - d.mr.left, ev.clientY - d.mr.top, pr]);
  }
  d.pred = (e.getPredictedEvents ? e.getPredictedEvents() : []).slice(0, 2).map(ev => [ev.clientX - d.mr.left, ev.clientY - d.mr.top, d.live.length ? d.live[d.live.length - 1][2] : 0.5]);
  if (rafT) return;
  rafT = requestAnimationFrame(() => {
    rafT = null; if (!S.mdrag) return;
    const lp = inkSvg.querySelector('#livePath'); if (!lp) return;
    const pts = d.pred && d.pred.length ? d.live.concat(d.pred) : d.live;
    lp.setAttribute('d', d.k === 'hl' ? Ink.linePath(pts) : Ink.penPath(pts, MARGIN_PEN, { simulate: Ink.simulated(d.p), live: true }));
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
  const hit = ink.st.filter(st => { const pts = strokeAbs(st, mr, tops); return pts && pts.some(q => Math.hypot(q.x - lx, q.y - ly) < 16); });
  if (!hit.length) return;
  const ids = new Set(hit.map(x => x.id)); ink.st = ink.st.filter(x => !ids.has(x.id)); S.mdrag.removed.push(...hit); drawInk(); rerenderBlocks(); saveInk(S.sec);
}

// ink viewer on narrow screens
function showInkSheet(b) {
  const ink = S.ink[S.sec]; const sts = ink ? ink.st.filter(s => s.a === b) : []; if (!sts.length) return;
  const W = 300, fs = 20; let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
  const paths = sts.map(st => { const pts = []; for (let i = 0; i < st.p.length; i += 3) { const x = st.p[i] / 1000 * W, y = st.p[i + 1] / 100 * fs; minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); pts.push({ x, y, p: Math.max(0.05, st.p[i + 2] / 100) }); } return { st, pts }; });
  const pad = 16, vb = `${minX - pad} ${minY - pad} ${maxX - minX + pad * 2} ${maxY - minY + pad * 2}`;
  const body = paths.map(({ st, pts }) => st.k === 'hl' ? `<path d="${inkPathD(st, pts)}" fill="none" stroke="${Prefs.hex(st.c)}" stroke-width="${MARGIN_HL}" stroke-linecap="round" opacity=".38"/>` : `<path d="${inkPathD(st, pts)}" fill="${PEN_VARS[st.c] || PEN_VARS[1]}"/>`).join('');
  const sh = $('#sheet'); sh.innerHTML = `<div class="grab"></div><div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px"><b>ما كتبته في الهامش هنا</b><button class="ib" id="shX" aria-label="إغلاق"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div><svg viewBox="${vb}" role="img" aria-label="كتابة بخط اليد">${body}</svg>`;
  sh.hidden = false; $('#shX').onclick = () => { sh.hidden = true; };
}

// ---------- drawers: contents, book notes, settings ----------
function openDrawer(title, html, bind) { $('#dTitle').textContent = title; $('#dBody').innerHTML = html; $('#drawer').hidden = false; if (bind) bind($('#dBody')); }
$('#dClose').onclick = () => { $('#drawer').hidden = true; };
$('#rToc').onclick = () => openDrawer('الفهرس', S.book.sections.map((s, i) => `<button class="ditem" data-s="${i}" aria-current="${i === S.sec}">${esc(s.t)}<small>${ar(s.b.length)} فقرة</small></button>`).join(''), body => body.onclick = e => { const b = e.target.closest('[data-s]'); if (b) { $('#drawer').hidden = true; renderSection(+b.dataset.s, 0); } });
$('#rNotes').onclick = () => {
  const hs = S.ann.hl.slice().sort((a, b) => a.s - b.s || a.b1 - b.b1 || a.o1 - b.o1);
  const html = hs.length ? hs.map(h => `<button class="ditem" data-h="${esc(h.id)}"><small><span class="dot" style="display:inline-block;background:${Prefs.hex(h.c)};vertical-align:middle;margin-inline-end:6px"></span>${esc(S.book.sections[h.s] ? S.book.sections[h.s].t : '')}</small>${esc(h.text || '')}${h.note ? `<small style="color:var(--ink)">${esc(h.note)}</small>` : ''}</button>`).join('') : '<p style="color:var(--muted);padding:12px">لم تظلّل شيئاً في هذا الكتاب بعد.</p>';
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
    <div class="setrow"><span>مظهر التطبيق</span>${seg('theme', [['auto', 'تلقائي'], ['light', 'نهاري'], ['dark', 'ليلي'], ['eink', 'حبر إلكتروني']])}</div>
    <div class="setrow"><span>طريقة القراءة</span>${seg('kmode', [['pages', 'صفحات'], ['scroll', 'تمرير مع الهامش']])}</div>
    <div class="setrow"><span>مربع الملاحظة بعد التظليل</span>${seg('autoNote', [['on', 'يفتح تلقائياً'], ['off', 'عند الطلب']])}</div>
    ${paged() ? '<p class="khelp">انقر طرف الصفحة أو اسحب بإصبعك لتقليبها، وانقر وسطها لإظهار الأدوات. القلم يظلّل ولا يقلّب.</p>' : `<div class="setrow"><span>جهة الهامش</span>${seg('mside', [['left', 'يسار'], ['right', 'يمين']])}</div><p class="khelp">في طريقة التمرير يظهر الهامش بجانب النص لتكتب فيه بالقلم.</p>`}`, body => body.onclick = e => {
    const f = e.target.closest('[data-fs]'); const k = e.target.closest('[data-k]');
    if (f) { SET.fs = Math.max(15, Math.min(30, SET.fs + +f.dataset.fs)); saveSet(); }
    else if (k) { const v = k.dataset.v; if (k.dataset.k === 'theme') setTheme(v); else { SET[k.dataset.k] = k.dataset.k === 'lh' ? +v : v; saveSet(); } }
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
    const src = b.pages ? (a.pn || []) : (a.hl || []);
    const nmap = numberMap(src); const G = groupIndex(src);
    for (const h of (a.hl || [])) items.push({ h, b, cid: Prefs.cid(h.c), n: nmap[h.id], nmap, gr: G.root(h.id) });
    for (const n of (a.pn || [])) { const pi = b.pages ? b.pages.indexOf(n.k) : -1; if (pi < 0) continue; const cid = n.cid || Prefs.cid(n.col) || (n.ci != null && n.ci >= 0 ? 'c' + (n.ci + 1) : ''); items.push({ b, pdf: true, k: n.k, pi, img: n.img, cid, n: nmap[n.id], nmap, h: { id: n.id, c: cid, text: n.q || '', note: n.note, tp: n.tp, g: n.g, ln: n.ln, ts: n.ts, y: n.y }, gr: G.root(n.id) }); }
  }
  const place = x => x.pdf ? [x.pi, x.h.y ?? 1e9, x.h.ts || 0] : [x.h.s || 0, x.h.b1 || 0, x.h.o1 || 0, x.h.ts || 0];
  const placeCmp = (a, b) => { const pa = place(a), pb = place(b); for (let i = 0; i < Math.min(pa.length, pb.length); i++) if (pa[i] !== pb[i]) return pa[i] - pb[i]; return 0; };
  const gmap = new Map(); items.forEach(x => { const key = x.b.id + '|' + x.gr; if (!gmap.has(key)) gmap.set(key, []); gmap.get(key).push(x); });
  items.length = 0;
  for (const mem of gmap.values()) {
    mem.sort(placeCmp); const byTime = mem.slice().sort((p, q) => (p.h.ts || 0) - (q.h.ts || 0));
    const withNote = byTime.find(m => m.h.note) || byTime[0], withTp = byTime.find(m => m.h.tp);
    items.push(Object.assign({}, mem[0], { mem, cids: new Set(mem.map(m => m.cid)), h: Object.assign({}, mem[0].h, { note: withNote.h.note, tp: withTp ? withTp.h.tp : undefined, ts: Math.max(...mem.map(m => m.h.ts || 0)) }) }));
  }
  const counts = {}; items.forEach(x => { counts[x.b.id] = (counts[x.b.id] || 0) + 1; });
  sideStats.notes = items.length; $('#cntNotes').textContent = items.length ? ar(items.length) : '';
  const cc = {}; items.forEach(x => x.cids.forEach(c => { cc[c] = (cc[c] || 0) + 1; }));
  const tc = {}; items.forEach(x => { if (x.h.tp) tc[x.h.tp] = (tc[x.h.tp] || 0) + 1; });
  if (S.nTopic && !Prefs.topic(S.nTopic)) S.nTopic = '';
  $('#nBooks').innerHTML = `<button class="frow" data-nb="all" aria-pressed="${S.nBook === 'all'}">كل الكتب<span class="n">${ar(items.length)}</span></button>` + books.filter(b => counts[b.id]).map(b => `<button class="frow" data-nb="${esc(b.id)}" aria-pressed="${S.nBook === b.id}">${esc(b.title)}<span class="n">${ar(counts[b.id])}</span></button>`).join('');
  $('#nColors').innerHTML = Prefs.colors().map(c => `<button class="frow" data-nc="${esc(c.id)}" aria-pressed="${S.nColor === c.id}"><span class="dot" style="background:${c.hex}"></span>${esc(c.name)}<span class="n">${ar(cc[c.id] || 0)}</span></button>`).join('');
  const tps = Prefs.topics();
  $('#nTopics').innerHTML = tps.length ? tps.map(t => `<button class="frow" data-nt="${esc(t.id)}" aria-pressed="${S.nTopic === t.id}"><span class="tpi" aria-hidden="true">#</span>${esc(t.name)}<span class="n">${ar(tc[t.id] || 0)}</span></button>`).join('') : '<p class="nhint">اربط اقتباساتك بموضوع من مربع الملاحظة بعد التظليل، وتظهر المواضيع هنا.</p>';
  let list = items.filter(x => (S.nBook === 'all' || x.b.id === S.nBook) && (!S.nColor || x.cids.has(S.nColor)) && (!S.nTopic || x.h.tp === S.nTopic) && (!S.nOnly || x.h.note));
  $('#nOnly').setAttribute('aria-pressed', !!S.nOnly);
  const q = S.nq.trim(); if (q) list = list.filter(x => ((x.h.note || '') + ' ' + x.mem.map(m => m.pdf ? '' : (m.h.text || '')).join(' ')).includes(q));
  const bookOrder = Object.fromEntries(books.map((b, i) => [b.id, i]));
  if (SET.nsort === 'pages') list.sort((a, b) => bookOrder[a.b.id] - bookOrder[b.b.id] || placeCmp(a, b));
  else list.sort((a, b) => (b.h.ts || 0) - (a.h.ts || 0));
  $('#nSort').querySelectorAll('[data-ns]').forEach(b => b.setAttribute('aria-pressed', (SET.nsort === 'pages' ? 'pages' : 'new') === b.dataset.ns));
  $('#nTitle').innerHTML = S.nTopic && Prefs.topic(S.nTopic) ? `<span class="tpi" aria-hidden="true">#</span>${esc(Prefs.topic(S.nTopic).name)}<button class="tpclear" id="tpClear" aria-label="كل الحواشي"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>` : 'الحواشي';
  const tc0 = $('#tpClear'); if (tc0) tc0.onclick = () => { S.nTopic = ''; renderNotes(); };
  sideActive();
  S.nList = list;
  const imgSrc = v => !v ? '' : (/^data:image\/jpeg;base64,/.test(v) ? v : (/^[a-z0-9]{32}$/.test(v) ? '/_blob/' + v : ''));
  $('#nCards').innerHTML = list.length ? list.map((x, i) => `<article class="ncard" data-card="${esc(x.b.id + '|' + x.h.id)}"><div class="ref">${x.n ? `<span class="nnum" title="رقم الحاشية في الكتاب">${ar(x.n)}</span>` : ''}<span class="dot" style="background:${Prefs.hex(x.cid)}" title="${esc(Prefs.name(x.cid))}"></span>${esc(x.b.title)}${x.pdf ? ' · صفحة ' + [...new Set(x.mem.map(m => m.pi + 1))].map(ar).join(' و') : ''}${x.mem.length > 1 ? ' · ' + ar(x.mem.length) + ' تظليلات' : ''}${x.h.tp && Prefs.topic(x.h.tp) ? `<button class="tpchip" data-tp="${esc(x.h.tp)}">#${esc(Prefs.topic(x.h.tp).name)}</button>` : ''}</div>
    ${x.mem.map((m, j) => `<button class="nmem" data-gm="${i}|${j}" title="افتحها في الكتاب">${m.pdf ? (imgSrc(m.img) ? `<img class="nimg" src="${imgSrc(m.img)}" alt="لقطة من الصفحة">` : '') : (u => `<img class="nimg" src="${u}"${snapWAttr(u)} alt="لقطة من المقطع المظلل">`)(textSnap(m.h.text || '', m.h.c, effU(m.h), x.b.dir))}${x.mem.length > 1 && m.pdf ? `<span class="nmp">صفحة ${ar(m.pi + 1)}</span>` : ''}</button>`).join('')}${x.h.note ? `<div class="note">${esc(x.h.note)}</div>` : ''}
    <div class="acts"><button class="btn" data-go="${i}">افتح في الكتاب</button><button class="btn ghost" data-cp="${i}">نسخ</button><span style="flex:1"></span><button class="btn ghost del" data-del="${i}">حذف</button></div></article>`).join('') : `<p class="empty">${items.length ? 'لا حواشي تطابق هذه التصفية.' : 'لا حواشي بعد. افتح كتاباً وظلّل ما يهمك، وسيظهر هنا.'}</p>`;
}
$('#nBooks').addEventListener('click', e => { const b = e.target.closest('[data-nb]'); if (b) { S.nBook = b.dataset.nb; renderNotes(); } });
$('#nColors').addEventListener('click', e => { const b = e.target.closest('[data-nc]'); if (b) { S.nColor = S.nColor === b.dataset.nc ? '' : b.dataset.nc; renderNotes(); } });
$('#nTopics').addEventListener('click', e => { const b = e.target.closest('[data-nt]'); if (b) { S.nTopic = S.nTopic === b.dataset.nt ? '' : b.dataset.nt; renderNotes(); } });
$('#nOnly').addEventListener('click', () => { S.nOnly = !S.nOnly; renderNotes(); });
$('#nSort').addEventListener('click', e => { const b = e.target.closest('[data-ns]'); if (!b) return; SET.nsort = b.dataset.ns; saveSet(); renderNotes(); });
$('#nq').addEventListener('input', e => { S.nq = e.target.value; clearTimeout(S.nqT); S.nqT = setTimeout(renderNotes, 200); });
$('#nCards').addEventListener('click', async e => {
  const tpb = e.target.closest('[data-tp]'); if (tpb) { S.nTopic = tpb.dataset.tp; S.nBook = 'all'; renderNotes(); return; }
  const lk = e.target.closest('[data-lk]');
  if (lk) {
    const key = lk.dataset.lk; let card = $('#nCards').querySelector(`[data-card="${CSS.escape(key)}"]`);
    if (!card) { S.nBook = key.split('|')[0]; S.nColor = ''; S.nTopic = ''; S.nOnly = false; $('#nOnly').setAttribute('aria-pressed', 'false'); await renderNotes(); card = $('#nCards').querySelector(`[data-card="${CSS.escape(key)}"]`); }
    if (card) { card.scrollIntoView({ block: 'center', behavior: 'smooth' }); card.classList.add('flash'); setTimeout(() => card.classList.remove('flash'), 1600); }
    return;
  }
  const dl = e.target.closest('[data-del]');
  if (dl) { const x = S.nList[+dl.dataset.del]; if (x) deleteNote(x); return; }
  const gm = e.target.closest('[data-gm]');
  if (gm) { const [i, j] = gm.dataset.gm.split('|').map(Number); const x = S.nList[i] && S.nList[i].mem[j]; if (!x) return; if (x.pdf) { await openBook(x.b); Pages.goToKey(x.k); return; } await openBook(x.b); if (S.book) await renderSection(x.h.s, x.h.b1); return; }
  const g = e.target.closest('[data-go]'), c = e.target.closest('[data-cp]');
  if (c) { const x = S.nList[+c.dataset.cp]; copyText([...x.mem.map(m => m.pdf ? '' : (m.h.text || '')), x.h.note || ''].filter(Boolean).join('\n') + '\n— ' + x.b.title + (x.pdf ? '، صفحة ' + [...new Set(x.mem.map(m => m.pi + 1))].map(ar).join(' و') : '')); }
  if (g) { const x = S.nList[+g.dataset.go]; if (x.pdf) { await openBook(x.b); Pages.goToKey(x.k); return; } await openBook(x.b); if (S.book) await renderSection(x.h.s, x.h.b1); }
});
// delete a highlight and its note from the notes page
async function deleteNote(x) {
  const mem = x.mem || [x]; const ids = new Set(mem.map(m => m.h.id));
  const ok = await confirmBox('حذف الحاشية' + (x.n ? ' ' + ar(x.n) : '') + '؟', (mem.length > 1 ? 'تُحذف ' + ar(mem.length) + ' تظليلات وملاحظتها' : 'يُحذف التظليل وملاحظته') + ' من الكتاب في كل أجهزتك.', 'احذف', true);
  if (!ok) return;
  try {
    const a = await Store.loadAnn(x.b.id);
    const strip = z => z.ln && z.ln.some(id => ids.has(id)) ? Object.assign({}, z, { ln: z.ln.filter(id => !ids.has(id)) }) : z;
    const drop = list => (list || []).filter(z => !ids.has(z.id)).map(strip);
    for (const k of new Set(mem.filter(m => m.pdf).map(m => m.k))) {
      const d = await Store.loadPage(x.b.id, k);
      const st = (d.st || []).filter(z => !ids.has(z.id) && !ids.has(z.part)).map(strip);
      Store.savePage(x.b.id, k, { st, upd: now() });
    }
    Store.saveAnn(x.b.id, Object.assign({}, a, { hl: drop(a.hl), pn: drop(a.pn), upd: now() }), 0);
    Store.flushAll();
    const card = $('#nCards').querySelector(`[data-card="${CSS.escape(x.b.id + '|' + x.h.id)}"]`); if (card) card.remove();
    toast('حُذفت الحاشية');
    setTimeout(() => { if (document.body.dataset.view === 'notes') renderNotes(); sideCounts(); }, 1200);
  } catch (err) { toast('ما قدرت أحذفها الحين'); }
}
$('#copyAll').onclick = () => {
  const list = S.nList || []; if (!list.length) { toast('لا حواشي لنسخها'); return; }
  const groups = {}; list.forEach(x => { (groups[x.b.title] = groups[x.b.title] || []).push(x); });
  const md = (S.nTopic && Prefs.topic(S.nTopic) ? `# ${Prefs.topic(S.nTopic).name}\n\n` : '') + Object.entries(groups).map(([t, xs]) => `## ${t}\n\n` + xs.map(x => [(x.mem || [x]).filter(m => !m.pdf && m.h.text).map(m => `> ${m.h.text}`).join('\n>\n'), x.h.note || '', `(${[x.pdf ? 'صفحة ' + ar(x.pi + 1) : '', Prefs.name(x.cid)].filter(Boolean).join('، ')})`].filter(Boolean).join('\n')).join('\n\n')).join('\n\n');
  copyText(md);
};


// ================= SETTINGS =================
const THEMES = [['auto', 'تلقائي', 'يتبع إعداد جهازك'], ['light', 'نهاري', 'ورق فاتح'], ['dark', 'ليلي', 'خلفية داكنة'], ['eink', 'حبر إلكتروني', 'أبيض وأسود، بلا ألوان ولا حركة']];
const THEME_ICON = {
  auto: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path class="fillp" d="M12 4a8 8 0 0 1 0 16z"/></svg>',
  light: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/></svg>',
  dark: '<svg viewBox="0 0 24 24"><path d="M19.5 14.6A8 8 0 0 1 9.4 4.5a8 8 0 1 0 10.1 10.1z"/></svg>',
  eink: '<svg viewBox="0 0 24 24"><rect x="5" y="2.8" width="14" height="18.4" rx="2"/><path d="M8.5 7.5h7M8.5 11h7M8.5 14.5h4.5"/></svg>',
};
function setTheme(v) {
  SET.theme = v; saveSet(); themeQ();
  snapCache.clear();
  if (document.body.dataset.view === 'read' && S.book) rerenderBlocks();
  if (document.body.dataset.view === 'notes') renderNotes();
  if (document.body.dataset.view === 'settings') renderSettings();
}
function themeQ() { const b = $('#themeQ'); const t = THEMES.find(x => x[0] === SET.theme) || THEMES[0]; b.innerHTML = THEME_ICON[t[0]]; b.title = 'المظهر: ' + t[1]; b.setAttribute('aria-label', 'المظهر: ' + t[1] + '، اضغط للتبديل'); }
$('#themeQ').onclick = () => { const order = THEMES.map(t => t[0]); const nx = order[(order.indexOf(SET.theme) + 1) % order.length]; setTheme(nx); toast('المظهر: ' + THEMES.find(t => t[0] === nx)[1]); };
themeQ();

async function renderSettings() {
  const body = $('#settingsBody');
  const colors = Prefs.colors(), topics = Prefs.topics();
  // how many quotes use each colour and topic
  let cc = {}, tc = {};
  try { const anns = await Store.allAnns(); anns.forEach(a => { (a.hl || []).forEach(h => { const c = Prefs.cid(h.c); cc[c] = (cc[c] || 0) + 1; if (h.tp) tc[h.tp] = (tc[h.tp] || 0) + 1; }); (a.pn || []).forEach(n => { const c = n.cid || Prefs.cid(n.col); cc[c] = (cc[c] || 0) + 1; if (n.tp) tc[n.tp] = (tc[n.tp] || 0) + 1; }); }); } catch (e) { /* counts are optional */ }
  if (document.body.dataset.view !== 'settings') return;
  body.innerHTML = `
  <section class="sset"><h2>المظهر</h2>
    <div class="themes">${THEMES.map(([v, l, d]) => `<button class="thm thm-${v}" data-thm="${v}" aria-pressed="${SET.theme === v}"><span class="thmi">${THEME_ICON[v]}</span><b>${l}</b><small>${d}</small></button>`).join('')}</div>
  </section>
  <section class="sset"><h2>ألوان التظليل ومعانيها</h2>
    <p class="shelp">كل لون له معنى وشكل تختاره (فسفوري أو خط متعرج أو خط مستقيم)، ويظهر في كل الكتب وملفات PDF وصفحة الحواشي. غيّر اللون أو اسمه، والتظليلات القديمة تتحدث معه.</p>
    <div class="clist">${colors.map((c, i) => `<div class="crow" data-cid="${esc(c.id)}">
      <label class="cpick" style="background:${c.hex}"><span class="sr">لون ${esc(c.name)}</span><input type="color" value="${c.hex}" data-ch="${esc(c.id)}"></label>
      <input class="cname" type="text" value="${esc(c.name)}" data-cn="${esc(c.id)}" aria-label="معنى اللون" maxlength="60">
      <span class="cst" role="group" aria-label="شكل التظليل">${HSTYLES.map(([k, l]) => `<button class="hsb2" data-cst="${esc(c.id)}" data-v="${k}" aria-label="${l}" title="${l}" aria-pressed="${Prefs.style(c.id) === k}" style="--tipc:${c.hex}">${HS_ICON[k]}</button>`).join('')}</span>
      <span class="ccount">${ar(cc[c.id] || 0)} اقتباس</span>
      <span class="cbtns"><button class="ib" data-up="${esc(c.id)}" aria-label="قدّمه" ${i === 0 ? 'disabled' : ''}><svg viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></svg></button><button class="ib" data-down="${esc(c.id)}" aria-label="أخّره" ${i === colors.length - 1 ? 'disabled' : ''}><svg viewBox="0 0 24 24"><path d="M12 5v14M6 13l6 6 6-6"/></svg></button><button class="ib" data-cdel="${esc(c.id)}" aria-label="احذف اللون" ${colors.length <= 1 ? 'disabled' : ''}><svg viewBox="0 0 24 24"><path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13"/></svg></button></span>
    </div>`).join('')}</div>
    <button class="btn ghost" id="cAdd">+ أضف لوناً</button>
  </section>
  <section class="sset"><h2>المواضيع</h2>
    <p class="shelp">اربط اقتباسات من كتب مختلفة بموضوع واحد. تختار الموضوع من مربع الملاحظة بعد التظليل، وتلقى كل اقتباساته في الحواشي.</p>
    <form class="tadd" id="tAdd"><input type="text" id="tName" placeholder="اسم موضوع جديد، مثل: الحرية أو العقد الاجتماعي" maxlength="60" aria-label="اسم الموضوع"><button class="btn" type="submit">أضف</button></form>
    <div class="tlist">${topics.length ? topics.map(t => `<div class="trow" data-tid="${esc(t.id)}">
      <span class="tpi" aria-hidden="true">#</span><input class="tname" type="text" value="${esc(t.name)}" data-tn="${esc(t.id)}" aria-label="اسم الموضوع" maxlength="60">
      <button class="tcount" data-topen="${esc(t.id)}">${ar(tc[t.id] || 0)} اقتباس ←</button>
      <button class="ib" data-tdel="${esc(t.id)}" aria-label="احذف الموضوع"><svg viewBox="0 0 24 24"><path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13"/></svg></button>
    </div>`).join('') : '<p class="sempty">لا مواضيع بعد.</p>'}</div>
  </section>
  <section class="sset"><h2>القراءة والكتابة</h2>
    <div class="setrow"><span>مربع الملاحظة بعد التظليل</span><div class="seg" id="sAuto"><button data-a="on" aria-pressed="${autoNote()}">يفتح تلقائياً</button><button data-a="off" aria-pressed="${!autoNote()}">عند الطلب</button></div></div>
    <p class="shelp">خط القراءة وحجمه ولون الصفحة تجدها داخل القارئ من زر «Aa».</p>
  </section>
  <section class="sset"><h2>التحديثات</h2>
    <div class="setrow"><span>الإصدار ${ar(APP_VERSION.replace(/\D/g, ''))}</span><button class="btn" id="sUpd">تحميل التحديث</button></div>
    <p class="shelp">ينزّل آخر نسخة من دفتري ويعيد فتحه. كتبك وحواشيك ما تتأثر.</p>
  </section>
  <section class="sset"><h2>الحساب والمزامنة</h2>
    <div class="setrow"><span>${Store.user ? 'مسجّل باسم ' + esc(Store.user.email || '') : 'غير مسجّل، وبياناتك على هذا الجهاز فقط'}</span><button class="btn ghost" id="sAcc">${Store.user ? 'الحساب' : 'سجّل دخولك'}</button></div>
  </section>`;
}
let colorT = {};
$('#settingsBody').addEventListener('click', async e => {
  const th = e.target.closest('button[data-thm]'); if (th) { setTheme(th.dataset.thm); return; }
  const cs = e.target.closest('[data-cst]'); if (cs) { Prefs.updateColor(cs.dataset.cst, { st: cs.dataset.v }); renderSettings(); toast((HSTYLES.find(x => x[0] === cs.dataset.v) || [])[1] + ' لـ«' + Prefs.name(cs.dataset.cst) + '»'); return; }
  const up = e.target.closest('[data-up]'), dn = e.target.closest('[data-down]');
  if (up) { Prefs.moveColor(up.dataset.up, -1); renderSettings(); return; }
  if (dn) { Prefs.moveColor(dn.dataset.down, 1); renderSettings(); return; }
  const cd = e.target.closest('[data-cdel]');
  if (cd) { const c = Prefs.color(cd.dataset.cdel); const ok = await confirmBox('حذف لون «' + c.name + '»؟', 'التظليلات اللي بهذا اللون تبقى، لكن تظهر رمادية بدون معنى. تقدر تغيّر لونها من الكتاب.', 'احذف اللون', true); if (ok) { Prefs.removeColor(c.id); renderSettings(); } return; }
  if (e.target.closest('#cAdd')) { const pal = ['#F28C28', '#14A3A3', '#D6457A', '#6B7A8F', '#A0522D', '#3D9970']; const used = new Set(Prefs.colors().map(c => c.hex.toUpperCase())); const hx = pal.find(p => !used.has(p)) || '#F28C28'; Prefs.addColor(hx, 'لون جديد'); await renderSettings(); const last = $$('#settingsBody .cname').pop(); if (last) { last.focus(); last.select(); } return; }
  const td = e.target.closest('[data-tdel]');
  if (td) { const t = Prefs.topic(td.dataset.tdel); if (!t) return; const ok = await confirmBox('حذف موضوع «' + t.name + '»؟', 'الاقتباسات نفسها تبقى، بس ما تعود مربوطة بهذا الموضوع.', 'احذف الموضوع', true); if (ok) { Prefs.removeTopic(t.id); renderSettings(); } return; }
  const to = e.target.closest('[data-topen]'); if (to) { S.nTopic = to.dataset.topen; S.nBook = 'all'; S.nColor = ''; location.hash = 'notes'; return; }
  const sa = e.target.closest('#sAuto [data-a]'); if (sa) { SET.autoNote = sa.dataset.a; saveSet(); $$('#sAuto button').forEach(x => x.setAttribute('aria-pressed', x === sa)); return; }
  const ub = e.target.closest('#sUpd'); if (ub) { loadUpdate(ub); return; }
  if (e.target.closest('#sAcc')) { if (Store.canSync) accountBox(); else toast('المزامنة غير متاحة هنا'); }
});
$('#settingsBody').addEventListener('input', e => {
  const ch = e.target.closest('[data-ch]');
  if (ch) { const id = ch.dataset.ch; ch.parentElement.style.background = ch.value; clearTimeout(colorT[id]); colorT[id] = setTimeout(() => { Prefs.updateColor(id, { hex: ch.value }); snapCache.clear(); }, 250); }
});
$('#settingsBody').addEventListener('change', e => {
  const cn = e.target.closest('[data-cn]'); if (cn) { if (cn.value.trim()) Prefs.updateColor(cn.dataset.cn, { name: cn.value }); else cn.value = Prefs.name(cn.dataset.cn); return; }
  const tn = e.target.closest('[data-tn]'); if (tn) { if (tn.value.trim()) Prefs.renameTopic(tn.dataset.tn, tn.value); else tn.value = (Prefs.topic(tn.dataset.tn) || {}).name || ''; }
});
$('#settingsBody').addEventListener('submit', e => {
  if (e.target.id !== 'tAdd') return; e.preventDefault();
  const v = $('#tName').value.trim(); if (!v) return;
  Prefs.addTopic(v); toast('أُضيف الموضوع «' + v + '»'); renderSettings();
});
$('#settingsBody').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('.cname,.tname')) { e.preventDefault(); e.target.blur(); } });
// ---------- load the newest version of the app ----------
async function newestCache() { try { const ks = await caches.keys(); return ks.filter(k => /^daftari-v\d+$/.test(k)).sort((a, b) => +b.slice(9) - +a.slice(9))[0] || ''; } catch (e) { return ''; } }
async function loadUpdate(btn) {
  const label = btn.textContent; const done = t => { btn.textContent = t; setTimeout(() => { btn.disabled = false; btn.textContent = label; }, 4000); };
  btn.disabled = true; btn.textContent = 'أبحث عن تحديث…';
  if (S.meta) flushPos(); Store.flushAll();
  const restart = () => { btn.textContent = 'أعيد فتح دفتري…'; setTimeout(() => location.reload(), 500); };
  if (!('serviceWorker' in navigator)) { restart(); return; }
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) { restart(); return; }
    await reg.update();
    const nw = reg.installing || reg.waiting;
    if (nw) {
      btn.textContent = 'أنزّل التحديث…';
      await new Promise(res => { const t = setTimeout(res, 20000); const ck = () => { if (nw.state === 'activated' || nw.state === 'redundant') { clearTimeout(t); res(); } }; nw.addEventListener('statechange', ck); ck(); });
      restart(); return;
    }
    const newest = await newestCache();
    if (newest && newest !== APP_VERSION) { restart(); return; }
    done('عندك آخر نسخة ✓'); toast('تحققت: عندك آخر نسخة، الإصدار ' + ar(APP_VERSION.replace(/\D/g, '')));
  } catch (e) { done(navigator.onLine ? 'ما قدرت أحدّث، جرّب بعد شوي' : 'ما فيه اتصال بالإنترنت'); }
}

// colours or topics changed here or on another device
Prefs.onChange(() => {
  snapCache.clear();
  const v = document.body.dataset.view;
  if (v === 'read' && S.book) { renderColors(); rerenderBlocks(); drawInk(); }
  if (v === 'notes') renderNotes();
  if (v === 'pages' && window.Pages && Pages.refresh) Pages.refresh();
});

// ================= API for pages.js =================
const metaTimers = {};
window.App = {
  numberMap, planGroup, groupIndex,
  colorLegend,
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
  Prefs.init();
  Store.onLibrary((list, local) => {
    S.lib = list.filter(b => b && b.id && b.type === 'book'); const v = document.body.dataset.view; if (v === 'library') renderLibrary(); else { sideCounts(); if (v === 'notes') renderNotes(); }
    // files that never reached the account go up now from the device that has them
    if (!local) kickUploads();
  });
})();
}
