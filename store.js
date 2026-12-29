/* store.js — saves books, highlights, margin ink and reading position.
   Signed in: Supabase (table "docs" + private bucket "books", each user sees only their own rows and files),
   always mirrored in IndexedDB so the app opens and works offline. Signed out: this device only. */
(function () {
  // ---------- IndexedDB ----------
  let idbP = null;
  function idb() {
    if (idbP) return idbP;
    idbP = new Promise(res => {
      try {
        const r = indexedDB.open('maktaba', 1);
        r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('books'); d.createObjectStore('kv'); };
        r.onsuccess = () => res(r.result);
        r.onerror = () => res(null);
      } catch (e) { res(null); }
    });
    return idbP;
  }
  async function iget(store, key) { const d = await idb(); if (!d) return undefined; return new Promise(res => { try { const q = d.transaction(store).objectStore(store).get(key); q.onsuccess = () => res(q.result); q.onerror = () => res(undefined); } catch (e) { res(undefined); } }); }
  async function iput(store, key, val) { const d = await idb(); if (!d) return; return new Promise(res => { try { const t = d.transaction(store, 'readwrite'); t.objectStore(store).put(val, key); t.oncomplete = () => res(); t.onerror = () => res(); } catch (e) { res(); } }); }
  async function idel(store, key) { const d = await idb(); if (!d) return; return new Promise(res => { try { const t = d.transaction(store, 'readwrite'); t.objectStore(store).delete(key); t.oncomplete = () => res(); t.onerror = () => res(); } catch (e) { res(); } }); }

  // ---------- cloud (Supabase: one row per doc, book files in a private bucket) ----------
  const CFG = window.DAFTARI_CONFIG || {};
  const BUCKET = 'books', MAX_FILE = 50 * 1024 * 1024;
  let sb = null, user = null, uid = null, mode = 'connecting';
  const listeners = new Set();
  const setMode = m => { mode = m; listeners.forEach(f => f(m)); };
  const info = msg => { Store.onInfo ? Store.onInfo(msg) : (Store.onError && Store.onError(msg)); };
  const isNet = e => !navigator.onLine || /fetch|network|load failed|timeout/i.test(String((e && (e.message || e.error_description)) || e));

  // ids that changed while offline (or whose save failed) are sent again later
  const DIRTY = 'daftari.dirty', DEL = 'daftari.dirtyDel';
  const lsGet = k => { try { return JSON.parse(localStorage.getItem(k) || '[]'); } catch (e) { return []; } };
  const lsAdd = (k, ids) => { try { const s = new Set(lsGet(k)); ids.forEach(i => s.add(i)); localStorage.setItem(k, JSON.stringify([...s])); } catch (e) { /* ignore */ } };
  const lsDrop = (k, ids) => { try { const s = new Set(lsGet(k)); ids.forEach(i => s.delete(i)); localStorage.setItem(k, JSON.stringify([...s])); } catch (e) { /* ignore */ } };

  async function upsertRows(rows) {
    const { error } = await sb.from('docs').upsert(rows.map(r => ({ user_id: uid, id: r.id, type: (r.data && r.data.type) || null, data: r.data, updated_at: new Date().toISOString() })));
    if (error) throw error;
  }

  // one write at a time per doc; the latest value wins
  const queue = {};
  function write(id, data) {
    iput('kv', id, data);
    if (mode !== 'cloud') { if (uid) lsAdd(DIRTY, [id]); return; }
    const q = queue[id] || (queue[id] = { busy: false, next: null });
    q.next = data;
    if (!q.busy) pump(id);
  }
  let warned = 0;
  async function pump(id) {
    const q = queue[id]; if (!q || !q.next) { if (q) q.busy = false; return; }
    q.busy = true; const data = q.next; q.next = null;
    try { await upsertRows([{ id, data }]); lsDrop(DIRTY, [id]); }
    catch (e) {
      lsAdd(DIRTY, [id]);
      if (!isNet(e) && Date.now() - warned > 8000) { warned = Date.now(); Store.onError && Store.onError(/too large|payload/i.test(e.message || '') ? 'لم أستطع حفظ آخر تغيير لأنه كبير جداً' : 'تعذر الحفظ في حسابك الآن، وسأعيد المحاولة'); }
    }
    pump(id);
  }
  const debounced = {}, pending = {};
  function writeSoon(id, data, ms) { clearTimeout(debounced[id]); pending[id] = data; iput('kv', id, data); debounced[id] = setTimeout(() => { delete pending[id]; write(id, data); }, ms || 900); }
  function flushAll() { for (const id in pending) { clearTimeout(debounced[id]); const d = pending[id]; delete pending[id]; write(id, d); } }

  let flushing = false;
  async function flushDirty() {
    if (mode !== 'cloud' || flushing) return; flushing = true;
    try {
      const ids = lsGet(DIRTY);
      for (let i = 0; i < ids.length; i += 40) {
        const part = ids.slice(i, i + 40); const rows = [];
        for (const id of part) { const d = await iget('kv', id); if (d) rows.push({ id, data: d }); }
        if (rows.length) await upsertRows(rows);
        lsDrop(DIRTY, part);
      }
      const dels = lsGet(DEL);
      if (dels.length) { const { error } = await sb.from('docs').delete().in('id', dels); if (!error) lsDrop(DEL, dels); }
    } catch (e) { /* try again later */ }
    flushing = false;
  }

  function withTimeout(p, ms) { return Promise.race([p, new Promise(r => setTimeout(() => r({ timeout: true }), ms))]); }

  async function init() {
    if (!window.supabase || !CFG.url || !CFG.key) { setMode('local'); return mode; }
    try {
      sb = window.supabase.createClient(CFG.url, CFG.key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'daftari-auth' } });
      const r = await withTimeout(sb.auth.getSession(), 8000);
      let session = r && r.data && r.data.session;
      // offline with an expired token: keep working as this user and send changes once back online
      if (!session && r && r.timeout) { try { const s = JSON.parse(localStorage.getItem('daftari-auth') || 'null'); if (s && s.user && s.user.id) session = s; } catch (e) { /* ignore */ } }
      if (session && session.user) {
        user = session.user; uid = user.id; setMode('cloud');
        startRealtime();
        window.addEventListener('online', flushDirty);
        flushDirty();
        migrateLocal();
      } else setMode('local');
      let first = true;
      sb.auth.onAuthStateChange((ev, s) => {
        if (first) { first = false; if (ev === 'INITIAL_SESSION') return; }
        const now = s && s.user ? s.user.id : null;
        if ((ev === 'SIGNED_IN' && now !== uid) || ev === 'SIGNED_OUT') location.reload();
      });
    } catch (e) { setMode('local'); }
    return mode;
  }

  // ---------- account ----------
  function authMsg(e) {
    const m = String((e && e.message) || e || '');
    if (/invalid login/i.test(m)) return 'الإيميل أو كلمة المرور غير صحيحة';
    if (/not confirmed/i.test(m)) return 'أكّد بريدك من الرابط اللي وصلك أولاً، وبعدين سجّل دخولك';
    if (/already registered|already exists/i.test(m)) return 'هذا الإيميل له حساب، سجّل دخولك بدل إنشاء حساب';
    if (/at least|password should/i.test(m)) return 'كلمة المرور قصيرة، خلّها ٨ أحرف على الأقل';
    if (/signups? not allowed|disabled/i.test(m)) return 'إنشاء حسابات جديدة مقفل';
    if (/rate limit|too many/i.test(m)) return 'محاولات كثيرة، انتظر شوي وجرّب مرة ثانية';
    if (isNet(e)) return 'ما فيه اتصال بالإنترنت';
    return m || 'صار خطأ، جرّب مرة ثانية';
  }
  async function signIn(email, password) {
    if (!sb) throw new Error('المزامنة غير متاحة');
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw new Error(authMsg(error));
  }
  async function signUp(email, password) {
    if (!sb) throw new Error('المزامنة غير متاحة');
    const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } });
    if (error) throw new Error(authMsg(error));
    return !!(data && data.session);
  }
  async function signOut() { flushAll(); await flushDirty(); if (sb) await sb.auth.signOut(); }

  // ---------- realtime: other devices' changes ----------
  const watchers = {}; let libCb = null, libT = null;
  function startRealtime() {
    try {
      sb.channel('docs-' + uid).on('postgres_changes', { event: '*', schema: 'public', table: 'docs', filter: 'user_id=eq.' + uid }, p => {
        const row = p.new && p.new.id ? p.new : p.old || {};
        if ((row.type === 'book' || p.eventType === 'DELETE') && libCb) { clearTimeout(libT); libT = setTimeout(fetchLib, 400); }
        if (p.new && p.new.id && p.new.data) { iput('kv', p.new.id, p.new.data); const w = watchers[p.new.id]; if (w) w.forEach(f => { try { f(Object.assign({}, p.new.data)); } catch (e) { /* ignore */ } }); }
      }).subscribe();
    } catch (e) { /* realtime is a bonus; reads still work */ }
    document.addEventListener('visibilitychange', () => { if (!document.hidden && mode === 'cloud') { flushDirty(); if (libCb) fetchLib(); } });
  }
  async function selectAll(type, cols) {
    const out = []; let from = 0;
    for (;;) {
      let q = sb.from('docs').select(cols || 'data').order('id').range(from, from + 999);
      if (type) q = q.eq('type', type);
      const { data, error } = await q; if (error) throw error;
      out.push(...data); if (data.length < 1000) break; from += 1000;
    }
    return out;
  }
  async function fetchLib() {
    try {
      const rows = await selectAll('book');
      const list = rows.map(r => r.data).filter(Boolean);
      const local = await localList();
      // books saved on this device that have not reached the cloud yet stay listed
      const ids = new Set(list.map(b => b.id)); const dirty = new Set(lsGet(DIRTY));
      local.forEach(b => { if (b && !ids.has(b.id) && dirty.has('b_' + b.id)) list.push(b); });
      await saveLocalList(list);
      libCb && libCb(list, false);
    } catch (e) { /* keep the local list */ }
  }

  // ---------- first sign-in on a device: send what was saved here before ----------
  async function migrateLocal() {
    const flag = 'daftari.migrated.' + uid;
    try { if (localStorage.getItem(flag)) return; } catch (e) { return; }
    try {
      const d = await idb(); if (!d) return;
      const local = await new Promise(res => { const out = []; try { const c = d.transaction('kv').objectStore('kv').openCursor(); c.onsuccess = () => { const cur = c.result; if (!cur) return res(out); if (/^[baik]_/.test(String(cur.key))) out.push({ id: String(cur.key), data: cur.value }); cur.continue(); }; c.onerror = () => res(out); } catch (e) { res(out); } });
      if (!local.length) { localStorage.setItem(flag, '1'); return; }
      const cloud = new Map((await selectAll(null, 'id,upd:data->upd')).map(r => [r.id, r.upd || 0]));
      const books = local.filter(r => r.id.startsWith('b_') && r.data && r.data.type === 'book');
      const send = local.filter(r => !r.id.startsWith('b_') && (!cloud.has(r.id) || ((r.data && r.data.upd) || 0) > cloud.get(r.id)));
      let n = 0;
      for (const b of books) {
        const meta = b.data; if (cloud.has(b.id)) continue;
        info('أرفع مكتبة هذا الجهاز إلى حسابك: ' + (++n) + ' من ' + books.length);
        try {
          const content = await iget('books', meta.id);
          if (content && (meta.fmt === 'pdf' || content instanceof Blob || content instanceof ArrayBuffer)) {
            const blob = content instanceof Blob ? content : new Blob([content], { type: 'application/pdf' });
            meta.assets = await putPdf(meta.id, blob, null, true);
          } else if (content) meta.asset = await putContent(meta.id, content, true);
        } catch (e) { /* the book stays on this device; its notes still go up */ }
        send.push({ id: b.id, data: meta }); await iput('kv', b.id, meta);
      }
      for (let i = 0; i < send.length; i += 40) await upsertRows(send.slice(i, i + 40));
      localStorage.setItem(flag, '1');
      if (n) info('رفعت مكتبة هذا الجهاز إلى حسابك');
      if (libCb) fetchLib();
    } catch (e) { /* try again next start */ }
  }

  // ---------- files ----------
  const path = (id, ext) => uid + '/' + id + '.' + ext;
  async function upload(p, blob, type) {
    if (blob.size > MAX_FILE) { const e = new Error('حجم الملف أكبر من ٥٠ ميغابايت'); e.code = 'too_large'; throw e; }
    const { error } = await sb.storage.from(BUCKET).upload(p, blob, { upsert: true, contentType: type });
    if (error) throw error;
    return p;
  }
  async function download(p) {
    const { data, error } = await sb.storage.from(BUCKET).download(p);
    if (error) throw error;
    return data;
  }
  const isPath = v => typeof v === 'string' && v.indexOf('/') > 0;
  // ---------- library ----------
  async function localList() { return (await iget('kv', 'library')) || []; }
  async function saveLocalList(list) { await iput('kv', 'library', list); }
  function onLibrary(cb) {
    localList().then(l => cb(l, true));
    if (mode !== 'cloud') return () => {};
    libCb = cb; fetchLib();
    return () => { libCb = null; };
  }
  async function saveMeta(meta) {
    const list = await localList(); const i = list.findIndex(x => x.id === meta.id);
    if (i >= 0) list[i] = meta; else list.push(meta);
    await saveLocalList(list);
    write('b_' + meta.id, meta);
  }
  async function putContent(id, book, skipLocal) {
    if (!skipLocal) await iput('books', id, book);
    if (mode !== 'cloud') return null;
    const blob = new Blob([JSON.stringify(book)], { type: 'application/json' });
    return await upload(path(id, 'json'), blob, 'application/json');
  }
  async function getContent(meta) {
    const local = await iget('books', meta.id);
    if (local) return local;
    if (!isPath(meta.asset)) throw new Error('هذا الكتاب لسا ما ارتفع لحسابك. افتح دفتري على الجهاز اللي استوردته منه وهو متصل بالإنترنت، ويرتفع لحاله.');
    if (mode !== 'cloud') throw new Error('سجّل دخولك لتنزيل هذا الكتاب من حسابك');
    let book;
    try { book = JSON.parse(await (await download(meta.asset)).text()); } catch (e) { throw new Error('تعذر تنزيل الكتاب من حسابك الآن'); }
    await iput('books', meta.id, book);
    return book;
  }
  async function deleteBook(meta, inkSections) {
    const list = (await localList()).filter(x => x.id !== meta.id); await saveLocalList(list);
    await idel('books', meta.id); await idel('kv', 'a_' + meta.id);
    for (let s = 0; s < inkSections; s++) await idel('kv', 'i_' + meta.id + '_' + s);
    const ids = ['b_' + meta.id, 'a_' + meta.id]; for (let s = 0; s < inkSections; s++) ids.push('i_' + meta.id + '_' + s);
    await removeCloud(ids, [meta.asset]);
  }

  // ---------- annotations ----------
  async function readDoc(id) {
    if (mode === 'cloud' && !pending[id] && !lsGet(DIRTY).includes(id)) {
      try { const { data, error } = await sb.from('docs').select('data').eq('id', id).maybeSingle(); if (!error && data && data.data) { iput('kv', id, data.data); return Object.assign({}, data.data); } } catch (e) { /* use local */ }
    }
    return (await iget('kv', id)) || null;
  }
  function watchDoc(id, cb) {
    if (mode !== 'cloud') return () => {};
    (watchers[id] || (watchers[id] = new Set())).add(cb);
    return () => { if (watchers[id]) watchers[id].delete(cb); };
  }
  const loadAnn = async bookId => (await readDoc('a_' + bookId)) || { type: 'ann', book: bookId, hl: [], pos: null, pct: 0 };
  const saveAnn = (bookId, ann, ms) => writeSoon('a_' + bookId, Object.assign({ type: 'ann', book: bookId }, ann, { upd: Date.now() }), ms);
  const loadInk = async (bookId, s) => (await readDoc('i_' + bookId + '_' + s)) || { type: 'ink', book: bookId, s, st: [] };
  const saveInk = (bookId, s, ink) => writeSoon('i_' + bookId + '_' + s, Object.assign({ type: 'ink', book: bookId, s }, ink, { upd: Date.now() }), 700);
  async function allAnns() {
    if (mode === 'cloud') { try { return (await selectAll('ann')).map(r => r.data).filter(Boolean); } catch (e) { /* local */ } }
    const d = await idb(); if (!d) return [];
    return new Promise(res => { const out = []; try { const t = d.transaction('kv'); const c = t.objectStore('kv').openCursor(); c.onsuccess = () => { const cur = c.result; if (!cur) return res(out); if (String(cur.key).startsWith('a_')) out.push(cur.value); cur.continue(); }; c.onerror = () => res(out); } catch (e) { res(out); } });
  }

  // ---------- PDF files and page ink ----------
  // big PDFs go up in parts under the 50 MB per-file limit, and are joined again on download
  const PART = 45 * 1024 * 1024;
  async function putPdf(id, file, onProgress, skipLocal, upFile) {
    if (!skipLocal) await iput('books', id, file);
    if (mode !== 'cloud') return null;
    const src = upFile || file;
    const blob = src instanceof Blob ? src : new Blob([src], { type: 'application/pdf' });
    const n = Math.max(1, Math.ceil(blob.size / PART)); const paths = [];
    for (let i = 0; i < n; i++) {
      const part = n === 1 ? blob : blob.slice(i * PART, Math.min(blob.size, (i + 1) * PART), 'application/pdf');
      let tries = 0;
      for (;;) {
        try { paths.push(await upload(n === 1 ? path(id, 'pdf') : path(id, 'pdf.' + String(i).padStart(3, '0')), part, 'application/pdf')); break; }
        catch (e) { if (++tries < 3 && isNet(e)) { await new Promise(r => setTimeout(r, 2000 * tries)); continue; } throw e; }
      }
      onProgress && onProgress(i + 1, n);
    }
    return paths;
  }
  // books saved on this device whose file never reached the account (too big before, offline, or imported signed out)
  let uploading = false; const triedAt = {};
  async function uploadMissing(list, saveMeta, onStatus) {
    if (mode !== 'cloud' || uploading) return; uploading = true;
    try {
      for (const meta of list) {
        if (!meta || meta.type !== 'book' || meta.kind === 'nb' || meta.builtin) continue;
        const isPdf = meta.fmt === 'pdf';
        if (isPdf ? (meta.assets || []).some(isPath) : isPath(meta.asset)) continue;
        if (triedAt[meta.id] && Date.now() - triedAt[meta.id] < 10 * 60 * 1000) continue;
        const content = await iget('books', meta.id); if (!content) continue;
        triedAt[meta.id] = Date.now();
        try {
          onStatus && onStatus('أرفع «' + meta.title + '» إلى حسابك…');
          const m = Object.assign({}, meta);
          if (isPdf) {
            const file = content instanceof Blob ? content : new Blob([content], { type: 'application/pdf' });
            let up = file;
            if (window.Compress && file.size >= Compress.MIN_SIZE) {
              try { const c = await Compress.pdf(file, (i, n) => { if (onStatus && (i % 5 === 0 || i === n)) onStatus('أضغط «' + meta.title + '» قبل رفعه: صفحة ' + i + ' من ' + n); }); if (c) up = c; } catch (e) { /* upload the original */ }
            }
            m.assets = await putPdf(meta.id, file, (i, n) => { if (n > 1 && onStatus) onStatus('أرفع «' + meta.title + '» إلى حسابك: الجزء ' + i + ' من ' + n); }, true, up);
            if (up !== file) m.csize = up.size;
          }
          else m.asset = await putContent(meta.id, content, true);
          await saveMeta(m);
          onStatus && onStatus(null, 'رفعت «' + meta.title + '» إلى حسابك، وصار يفتح من أجهزتك الثانية');
        } catch (e) { onStatus && onStatus(null, 'ما قدرت أرفع «' + meta.title + '» الحين، وبحاول مرة ثانية لاحقاً'); }
      }
    } finally { uploading = false; onStatus && onStatus(null); }
  }
  async function getPdf(meta, onProgress) {
    const local = await iget('books', meta.id);
    if (local) return local instanceof Blob ? await local.arrayBuffer() : local;
    const ids = (meta.assets || []).filter(isPath);
    if (!ids.length) { const e = new Error('هذا الملف لسا ما ارتفع لحسابك. افتح دفتري على الجهاز اللي استوردته منه وهو متصل بالإنترنت، ويرتفع لحاله.'); e.code = 'missing'; throw e; }
    if (mode !== 'cloud') throw new Error('سجّل دخولك لتنزيل هذا الملف من حسابك');
    const bufs = [];
    for (let i = 0; i < ids.length; i++) { try { bufs.push(await download(ids[i])); } catch (e) { throw new Error('تعذر تنزيل الملف من حسابك الآن'); } onProgress && onProgress(i + 1, ids.length); }
    const blob = new Blob(bufs, { type: 'application/pdf' });
    await iput('books', meta.id, blob);
    return await blob.arrayBuffer();
  }
  // note snapshots stay inside the note as small JPEG data, so they sync with it
  async function uploadBlob() { return null; }
  async function removeCloud(ids, files) {
    if (!uid) return;
    if (mode !== 'cloud') { lsAdd(DEL, ids); lsDrop(DIRTY, ids); return; }
    lsDrop(DIRTY, ids);
    try { const { error } = await sb.from('docs').delete().in('id', ids); if (error) throw error; } catch (e) { lsAdd(DEL, ids); }
    const fs = (files || []).filter(isPath);
    if (fs.length) { try { await sb.storage.from(BUCKET).remove(fs); } catch (e) { /* ignore */ } }
  }
  const loadPage = async (bookId, k) => (await readDoc('k_' + bookId + '_' + k)) || { type: 'page', book: bookId, k, st: [] };
  const savePage = (bookId, k, data) => writeSoon('k_' + bookId + '_' + k, Object.assign({ type: 'page', book: bookId, k }, data), 700);
  async function deleteDocs(ids, assetIds) {
    for (const id of ids) await idel('kv', id);
    await removeCloud(ids, assetIds);
  }

  const Store = { init, onLibrary, saveMeta, putContent, getContent, deleteBook, loadAnn, saveAnn, loadInk, saveInk, watchDoc, allAnns, flushAll, iget, iput,
    putPdf, getPdf, loadPage, savePage, deleteDocs, uploadBlob, idelBook: id => idel('books', id), removeLocalMeta: async id => { const l = (await localList()).filter(x => x.id !== id); await saveLocalList(l); },
    uploadMissing, readDoc, saveDoc: (id, data, ms) => writeSoon(id, data, ms),
    signIn, signUp, signOut, get user() { return user; }, get canSync() { return !!sb; },
    get mode() { return mode; }, onMode: f => listeners.add(f), onError: null, onInfo: null };
  window.Store = Store;
})();
