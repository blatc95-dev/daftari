/* store.js — saves books, highlights, margin ink and reading position.
   Cloud (artifact db + assets, private to the viewer) when available, with a local IndexedDB mirror. */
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

  // ---------- cloud ----------
  let db = null, assets = null, uid = null, mode = 'connecting';
  const listeners = new Set();
  const setMode = m => { mode = m; listeners.forEach(f => f(m)); };
  const col = () => db.collection('data/users/' + uid);
  const doc = id => col().doc(id);

  // one write at a time per doc; the latest value wins
  const queue = {};
  function write(id, data) {
    iput('kv', id, data);
    if (mode !== 'cloud') return;
    const q = queue[id] || (queue[id] = { busy: false, next: null });
    q.next = data;
    if (!q.busy) pump(id);
  }
  async function pump(id) {
    const q = queue[id]; if (!q || !q.next) { if (q) q.busy = false; return; }
    q.busy = true; const data = q.next; q.next = null;
    try { await doc(id).set(data); }
    catch (e) {
      if (e && e.code === 'unavailable') { await new Promise(r => setTimeout(r, 1500 + Math.random() * 1000)); if (!q.next) q.next = data; }
      else if (e && e.code === 'quota_exceeded') { Store.onError && Store.onError('امتلأت مساحة الحفظ، احذف كتاباً لا تحتاجه'); }
      else if (e && e.code === 'invalid_argument') { Store.onError && Store.onError('لم أستطع حفظ آخر تغيير لأنه كبير جداً'); }
      else Store.onError && Store.onError('تعذر الحفظ في حسابك الآن، وسأحفظ على هذا الجهاز');
    }
    pump(id);
  }
  const debounced = {}, pending = {};
  function writeSoon(id, data, ms) { clearTimeout(debounced[id]); pending[id] = data; iput('kv', id, data); debounced[id] = setTimeout(() => { delete pending[id]; write(id, data); }, ms || 900); }
  function flushAll() { for (const id in pending) { clearTimeout(debounced[id]); const d = pending[id]; delete pending[id]; write(id, d); } }

  async function init() {
    const timeout = new Promise(r => setTimeout(() => r(null), 10000));
    try {
      const c = window.claude && window.claude.use ? window.claude : null;
      if (c) {
        const [d, u] = await Promise.race([Promise.all([c.use('db'), c.use('user')]), timeout.then(() => [null, null])]);
        if (d && u) { const id = await u.id(); if (id) { db = d; uid = id; assets = await c.use('assets').catch(() => null); setMode('cloud'); return mode; } }
      }
    } catch (e) { /* fall through */ }
    setMode('local');
    return mode;
  }

  // ---------- library ----------
  async function localList() { return (await iget('kv', 'library')) || []; }
  async function saveLocalList(list) { await iput('kv', 'library', list); }
  function onLibrary(cb) {
    localList().then(l => cb(l, true));
    if (mode !== 'cloud') return () => {};
    let unsub = () => {};
    try {
      unsub = col().where('type', '==', 'book').onSnapshot(snap => {
        const list = snap.docs.map(d => d.data()).filter(Boolean).map(x => Object.assign({}, x));
        cb(list, snap.metadata.fromCache);
        if (!snap.metadata.fromCache) saveLocalList(list);
      }, () => setMode('local'));
    } catch (e) { setMode('local'); }
    return unsub;
  }
  async function saveMeta(meta) {
    const list = await localList(); const i = list.findIndex(x => x.id === meta.id);
    if (i >= 0) list[i] = meta; else list.push(meta);
    await saveLocalList(list);
    write('b_' + meta.id, meta);
  }
  async function putContent(id, book) {
    await iput('books', id, book);
    if (mode !== 'cloud' || !assets) return null;
    const blob = new Blob([JSON.stringify(book)], { type: 'application/json' });
    const r = await assets.upload(blob, { type: 'application/json' });
    return r.id;
  }
  async function getContent(meta) {
    const local = await iget('books', meta.id);
    if (local) return local;
    if (!meta.asset) throw new Error('محتوى هذا الكتاب محفوظ على جهاز آخر فقط، فاستورده هنا مرة أخرى');
    const res = await fetch('/_blob/' + meta.asset);
    if (!res.ok) throw new Error('تعذر تنزيل الكتاب من حسابك الآن');
    const book = await res.json();
    await iput('books', meta.id, book);
    return book;
  }
  async function deleteBook(meta, inkSections) {
    const list = (await localList()).filter(x => x.id !== meta.id); await saveLocalList(list);
    await idel('books', meta.id); await idel('kv', 'a_' + meta.id);
    for (let s = 0; s < inkSections; s++) await idel('kv', 'i_' + meta.id + '_' + s);
    if (mode === 'cloud') {
      try { await doc('b_' + meta.id).delete(); await doc('a_' + meta.id).delete(); for (let s = 0; s < inkSections; s++) await doc('i_' + meta.id + '_' + s).delete(); } catch (e) { /* best effort */ }
      if (meta.asset && assets) { try { await assets.delete(meta.asset); } catch (e) { /* ignore */ } }
    }
  }

  // ---------- annotations ----------
  async function readDoc(id) {
    if (mode === 'cloud') { try { const s = await doc(id).get(); if (s.exists) { const d = Object.assign({}, s.data()); iput('kv', id, d); return d; } } catch (e) { /* use local */ } }
    return (await iget('kv', id)) || null;
  }
  function watchDoc(id, cb) {
    if (mode !== 'cloud') return () => {};
    try { return doc(id).onSnapshot(s => { if (!s.metadata.hasPendingWrites && s.exists) cb(Object.assign({}, s.data())); }, () => {}); } catch (e) { return () => {}; }
  }
  const loadAnn = async bookId => (await readDoc('a_' + bookId)) || { type: 'ann', book: bookId, hl: [], pos: null, pct: 0 };
  const saveAnn = (bookId, ann, ms) => writeSoon('a_' + bookId, Object.assign({ type: 'ann', book: bookId }, ann, { upd: Date.now() }), ms);
  const loadInk = async (bookId, s) => (await readDoc('i_' + bookId + '_' + s)) || { type: 'ink', book: bookId, s, st: [] };
  const saveInk = (bookId, s, ink) => writeSoon('i_' + bookId + '_' + s, Object.assign({ type: 'ink', book: bookId, s }, ink, { upd: Date.now() }), 700);
  async function allAnns() {
    if (mode === 'cloud') { try { const snap = await col().where('type', '==', 'ann').get(); return snap.docs.map(d => Object.assign({}, d.data())); } catch (e) { /* local */ } }
    const d = await idb(); if (!d) return [];
    return new Promise(res => { const out = []; try { const t = d.transaction('kv'); const c = t.objectStore('kv').openCursor(); c.onsuccess = () => { const cur = c.result; if (!cur) return res(out); if (String(cur.key).startsWith('a_')) out.push(cur.value); cur.continue(); }; c.onerror = () => res(out); } catch (e) { res(out); } });
  }

  // ---------- PDF files and page ink ----------
  const CHUNK = 19 * 1024 * 1024;
  async function putPdf(id, file, onProgress) {
    await iput('books', id, file);
    if (mode !== 'cloud' || !assets) return null;
    const ids = [];
    let start = 0, part = 0; const parts = Math.ceil(file.size / CHUNK);
    while (start < file.size) {
      let end = Math.min(file.size, start + CHUNK), tries = 0, done = false;
      while (!done) {
        try { const r = await assets.upload(file.slice(start, end, 'application/pdf'), { type: 'application/pdf' }); ids.push(r.id); done = true; }
        catch (e) {
          if (e && e.code === 'unsupported_type' && tries < 16 && end < file.size) { end -= 1; tries++; continue; }
          if (e && e.code === 'store_unavailable' && tries < 1) { tries++; await new Promise(r => setTimeout(r, 1500)); continue; }
          for (const x of ids) { try { await assets.delete(x); } catch (er) { /* ignore */ } }
          throw e;
        }
      }
      part++; onProgress && onProgress(part, parts);
      start = end;
    }
    return ids;
  }
  async function getPdf(meta, onProgress) {
    const local = await iget('books', meta.id);
    if (local) return local instanceof Blob ? await local.arrayBuffer() : local;
    const ids = meta.assets || [];
    if (!ids.length) throw new Error('هذا الملف محفوظ على جهاز آخر فقط لأنه لم يُرفع إلى حسابك، فاستورده هنا مرة أخرى');
    const bufs = [];
    for (let i = 0; i < ids.length; i++) { const r = await fetch('/_blob/' + ids[i]); if (!r.ok) throw new Error('تعذر تنزيل الملف من حسابك الآن'); bufs.push(await r.blob()); onProgress && onProgress(i + 1, ids.length); }
    const blob = new Blob(bufs, { type: 'application/pdf' });
    await iput('books', meta.id, blob);
    return await blob.arrayBuffer();
  }
  async function uploadBlob(blob, type) { if (mode !== 'cloud' || !assets) return null; try { const r = await assets.upload(blob, { type }); return r.id; } catch (e) { return null; } }
  const loadPage = async (bookId, k) => (await readDoc('k_' + bookId + '_' + k)) || { type: 'page', book: bookId, k, st: [] };
  const savePage = (bookId, k, data) => writeSoon('k_' + bookId + '_' + k, Object.assign({ type: 'page', book: bookId, k }, data), 700);
  async function deleteDocs(ids, assetIds) {
    for (const id of ids) await idel('kv', id);
    if (mode !== 'cloud') return;
    for (const id of ids) { try { await doc(id).delete(); } catch (e) { /* best effort */ } }
    if (assets) for (const a of (assetIds || [])) { try { await assets.delete(a); } catch (e) { /* ignore */ } }
  }

  const Store = { init, onLibrary, saveMeta, putContent, getContent, deleteBook, loadAnn, saveAnn, loadInk, saveInk, watchDoc, allAnns, flushAll, iget, iput,
    putPdf, getPdf, loadPage, savePage, deleteDocs, uploadBlob, idelBook: id => idel('books', id), removeLocalMeta: async id => { const l = (await localList()).filter(x => x.id !== id); await saveLocalList(l); },
    get mode() { return mode; }, onMode: f => listeners.add(f), onError: null };
  window.Store = Store;
})();
