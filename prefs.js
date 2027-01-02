/* prefs.js — highlight colours with their meanings, and topics; shared by every page and synced with the account */
(function () {
  const DEFAULT_COLORS = [
    { id: 'c1', hex: '#E9C94A', name: 'فكرة مهمة' },
    { id: 'c2', hex: '#4A86E8', name: 'تعريف' },
    { id: 'c3', hex: '#E2462C', name: 'اعتراض أو سؤال' },
    { id: 'c4', hex: '#2E9E5B', name: 'مثال أو شاهد' },
    { id: 'c5', hex: '#8A5CF6', name: 'للرجوع إليه' },
  ];
  // highlighter colours used by PDFs before colours became editable
  const LEGACY_HEX = { '#F2D04B': 'c1', '#7FB2FF': 'c2', '#FF8C7A': 'c3', '#7ED69A': 'c4', '#C9A7FF': 'c5' };
  const KEY = 'daftari.prefs', DOC = 'settings';
  const listeners = new Set();
  const uid = () => Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);
  const clean = s => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 60);

  let data = { colors: DEFAULT_COLORS.map(c => Object.assign({}, c)), topics: [], folders: [], upd: 0 };
  try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && Array.isArray(s.colors) && s.colors.length) data = Object.assign({ folders: [] }, s); } catch (e) { /* defaults */ }

  function adopt(d) {
    if (!d || !Array.isArray(d.colors) || !d.colors.length) return false;
    if ((d.upd || 0) <= (data.upd || 0)) return false;
    data = { colors: d.colors, topics: Array.isArray(d.topics) ? d.topics : [], folders: Array.isArray(d.folders) ? d.folders : [], upd: d.upd };
    try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { /* ignore */ }
    listeners.forEach(f => { try { f(); } catch (e) { /* ignore */ } });
    return true;
  }
  async function init() {
    if (!window.Store) return;
    try {
      const d = await Store.readDoc(DOC);
      if (d) adopt(d);
      else if (data.upd) save(); // first device to sign in shares its settings
      Store.watchDoc(DOC, adopt);
    } catch (e) { /* keep local */ }
  }
  function save() {
    data.upd = Date.now();
    try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { /* ignore */ }
    if (window.Store && Store.saveDoc) Store.saveDoc(DOC, { type: 'settings', colors: data.colors, topics: data.topics, folders: data.folders || [], upd: data.upd }, 600);
    listeners.forEach(f => { try { f(); } catch (e) { /* ignore */ } });
  }

  // ---------- colours ----------
  const colors = () => data.colors.slice();
  function cid(c) {
    if (c == null || c === '' || c === 0) return '';
    if (typeof c === 'number') return 'c' + c;
    if (/^\d+$/.test(c)) return 'c' + c;
    if (c[0] === '#') { const u = c.toUpperCase(); const hit = data.colors.find(x => x.hex.toUpperCase() === u); return hit ? hit.id : (LEGACY_HEX[u] || ''); }
    return c;
  }
  function color(c) {
    const id = cid(c);
    return data.colors.find(x => x.id === id) || (typeof c === 'string' && c[0] === '#' ? { id: '', hex: c, name: '' } : { id, hex: '#9A988F', name: 'لون محذوف' });
  }
  const hex = c => color(c).hex;
  // how the colour is drawn: 'mark' (highlighter), 'wave' (wavy line) or 'line' (straight line)
  const style = c => { const s = color(c).st; return s === 'wave' || s === 'line' ? s : 'mark'; };
  const name = c => color(c).name;
  function rgb(h) { const m = /^#?([0-9a-f]{6})$/i.exec(h || ''); if (!m) return [154, 152, 143]; const n = parseInt(m[1], 16); return [n >> 16, (n >> 8) & 255, n & 255]; }
  const eink = () => document.documentElement.getAttribute('data-theme') === 'eink';
  // a highlight's background: the colour, see-through enough to keep the text readable (grey on e-ink)
  function fill(c, a) {
    const [r, g, b] = rgb(hex(c));
    if (eink()) { const l = Math.round(0.3 * r + 0.59 * g + 0.11 * b); const v = Math.round(255 - (255 - l) * 0.55); return `rgb(${v},${v},${v})`; }
    const th = document.documentElement.getAttribute('data-theme'), rd = document.getElementById('reader');
    const dark = (rd && !rd.hidden && rd.dataset.kt) ? rd.dataset.kt === 'black' : (th === 'dark' || (!th && matchMedia('(prefers-color-scheme: dark)').matches));
    return `rgba(${r},${g},${b},${a == null ? (dark ? 0.5 : 0.34) : a})`;
  }
  function addColor(hexv, nm) { const c = { id: 'c' + uid(), hex: hexv || '#E9C94A', name: clean(nm) || 'لون جديد' }; data.colors.push(c); save(); return c.id; }
  function updateColor(id, patch) { data.colors = data.colors.map(c => c.id === id ? Object.assign({}, c, patch.name != null ? { name: clean(patch.name) } : {}, patch.hex ? { hex: patch.hex.toUpperCase() } : {}, ['mark', 'wave', 'line'].includes(patch.st) ? { st: patch.st } : {}) : c); save(); }
  function removeColor(id) { if (data.colors.length <= 1) return false; data.colors = data.colors.filter(c => c.id !== id); save(); return true; }
  function moveColor(id, dir) { const i = data.colors.findIndex(c => c.id === id), j = i + dir; if (i < 0 || j < 0 || j >= data.colors.length) return; const a = data.colors.slice(); [a[i], a[j]] = [a[j], a[i]]; data.colors = a; save(); }

  // ---------- topics ----------
  const topics = () => data.topics.slice().sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  const topic = id => data.topics.find(t => t.id === id) || null;
  function addTopic(nm) {
    nm = clean(nm); if (!nm) return '';
    const same = data.topics.find(t => t.name === nm); if (same) return same.id;
    const t = { id: 't' + uid(), name: nm }; data.topics.push(t); save(); return t.id;
  }
  function renameTopic(id, nm) { nm = clean(nm); if (!nm) return; data.topics = data.topics.map(t => t.id === id ? Object.assign({}, t, { name: nm }) : t); save(); }
  function removeTopic(id) { data.topics = data.topics.filter(t => t.id !== id); save(); }

  // ---------- folders: a book sits in one folder (its meta's folder) ----------
  const FOLDER_COLORS = ['#2B6BEA', '#2E9E5B', '#C9A227', '#E2462C', '#8A5CF6', '#6E6E73'];
  const folders = () => (data.folders || []).slice();
  const folder = id => (data.folders || []).find(x => x.id === id) || null;
  function addFolder(nm, color) { nm = clean(nm); if (!nm) return null; const x = { id: 'f' + uid(), name: nm, color: FOLDER_COLORS.includes(color) ? color : FOLDER_COLORS[0] }; data.folders = folders().concat([x]); save(); return x.id; }
  function updateFolder(id, patch) { data.folders = folders().map(x => x.id === id ? Object.assign({}, x, patch.name ? { name: clean(patch.name) || x.name } : {}, FOLDER_COLORS.includes(patch.color) ? { color: patch.color } : {}) : x); save(); }
  function removeFolder(id) { data.folders = folders().filter(x => x.id !== id); save(); }

  window.Prefs = { FOLDER_COLORS, folders, folder, addFolder, updateFolder, removeFolder, init, colors, cid, color, hex, name, style, fill, addColor, updateColor, removeColor, moveColor, topics, topic, addTopic, renameTopic, removeTopic, onChange: f => listeners.add(f) };
})();
