/* parse.js — turn an imported file into a book object:
   {v:1, title, author, dir, sections:[{t:title, b:[[kind,text],...]}]}
   kind: 'h' heading, 'p' paragraph, 'q' quote */
(function () {
  const MAX_BLOCKS = 400;
  const norm = s => s.replace(/[ \s]+/g, ' ').trim();
  const arabicRatio = s => { const m = s.slice(0, 4000).match(/[؀-ۿ]/g); const l = s.slice(0, 4000).match(/[A-Za-z؀-ۿ]/g); return l ? (m ? m.length : 0) / l.length : 0; };
  const HEAD_RE = /^(الباب|الفصل|الكتاب|كتاب|باب|فصل|المبحث|المطلب|الفرع|القسم|المقدمة|مقدمة|الخاتمة|خاتمة|تمهيد|chapter|part|section)(?=[\s:،.\-]|$)/i;

  function splitBig(sections) {
    const out = [];
    for (const s of sections) {
      if (s.b.length <= MAX_BLOCKS) { out.push(s); continue; }
      for (let i = 0, k = 1; i < s.b.length; i += MAX_BLOCKS, k++) out.push({ t: s.t + (k > 1 ? ' (' + k + ')' : ''), b: s.b.slice(i, i + MAX_BLOCKS) });
    }
    return out.filter(s => s.b.length);
  }

  function blocksToSections(blocks, fallbackTitle) {
    // start a new section at each heading once the current one has content
    const secs = []; let cur = { t: fallbackTitle, b: [] };
    for (const bl of blocks) {
      if (bl[0] === 'h' && cur.b.some(x => x[0] !== 'h')) { secs.push(cur); cur = { t: bl[1].slice(0, 80), b: [] }; }
      else if (bl[0] === 'h' && !cur.b.length) cur.t = bl[1].slice(0, 80);
      cur.b.push(bl);
    }
    if (cur.b.length) secs.push(cur);
    return splitBig(secs);
  }

  function decodeText(buf) {
    let s = new TextDecoder('utf-8').decode(buf);
    const bad = (s.match(/�/g) || []).length;
    if (bad > 20) { try { s = new TextDecoder('windows-1256').decode(buf); } catch (e) { /* keep utf-8 */ } }
    return s.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  }

  function parseText(str, name, isMd) {
    let parts = str.split(/\n\s*\n/);
    if (parts.length < 3) parts = str.split('\n');
    const blocks = [];
    for (let raw of parts) {
      const lines = raw.split('\n').map(l => l.trim()).filter(Boolean);
      if (!lines.length) continue;
      if (isMd) {
        const clean = l => norm(l.replace(/[*_`]/g, ''));
        let para = [];
        const flush = () => { if (para.length) { blocks.push(['p', clean(para.join(' '))]); para = []; } };
        for (const l of lines) {
          const m = l.match(/^(#{1,6})\s+(.*)/);
          if (m) { flush(); blocks.push(['h', clean(m[2])]); }
          else if (/^>\s?/.test(l)) { flush(); blocks.push(['q', clean(l.replace(/^>\s?/, ''))]); }
          else if (/^([-*+]|\d+[.)])\s+/.test(l)) { flush(); blocks.push(['p', clean(l.replace(/^[-*+]\s+/, ''))]); }
          else para.push(l);
        }
        flush();
        continue;
      }
      const t = norm(lines.join(' '));
      if (lines.length === 1 && t.length < 70 && HEAD_RE.test(t)) blocks.push(['h', t]);
      else blocks.push(['p', t]);
    }
    const title = name.replace(/\.[^.]+$/, '');
    return { title, author: '', dir: arabicRatio(str) > 0.3 ? 'rtl' : 'ltr', sections: blocksToSections(blocks, title) };
  }

  const BLOCK_TAGS = new Set(['P', 'LI', 'DD', 'DT', 'FIGCAPTION', 'PRE', 'TD', 'TH', 'CAPTION']);
  const HEAD_TAGS = new Set(['H1', 'H2', 'H3', 'H4', 'H5', 'H6']);
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NAV', 'HEAD', 'svg', 'SVG', 'MATH', 'NOSCRIPT', 'TEMPLATE', 'IMG', 'IMAGE']);
  const CONTAINERS = new Set(['DIV', 'SECTION', 'ARTICLE', 'MAIN', 'BODY', 'ASIDE', 'HEADER', 'FOOTER', 'BLOCKQUOTE', 'UL', 'OL', 'DL', 'TABLE', 'TBODY', 'THEAD', 'TR', 'FIGURE', 'CENTER', 'SPAN', 'FONT', 'A', 'B', 'I', 'EM', 'STRONG']);
  function hasBlockChild(el) { for (const c of el.children) { const n = c.tagName.toUpperCase(); if (BLOCK_TAGS.has(n) || HEAD_TAGS.has(n) || n === 'DIV' || n === 'SECTION' || n === 'BLOCKQUOTE' || n === 'UL' || n === 'OL' || n === 'TABLE' || n === 'P') return true; } return false; }
  function walk(el, out, inQuote) {
    for (const c of el.childNodes) {
      if (c.nodeType === 3) { const t = norm(c.nodeValue); if (t && t.length > 1 && el.tagName && CONTAINERS.has(el.tagName.toUpperCase()) && hasBlockChild(el)) out.push([inQuote ? 'q' : 'p', t]); continue; }
      if (c.nodeType !== 1) continue;
      const n = c.tagName.toUpperCase();
      if (SKIP.has(n) || SKIP.has(c.tagName)) continue;
      if (HEAD_TAGS.has(n)) { const t = norm(c.textContent); if (t) out.push(['h', t]); continue; }
      if (BLOCK_TAGS.has(n)) { if (n !== 'LI' || !hasBlockChild(c)) { const t = norm(c.textContent); if (t) out.push([inQuote ? 'q' : 'p', t]); } else walk(c, out, inQuote); continue; }
      if (n === 'BR') continue;
      if (hasBlockChild(c)) walk(c, out, inQuote || n === 'BLOCKQUOTE');
      else { const t = norm(c.textContent); if (t) out.push([inQuote || n === 'BLOCKQUOTE' ? 'q' : 'p', t]); }
    }
  }
  function parseDoc(text, type) {
    let doc = new DOMParser().parseFromString(text, type);
    if (doc.querySelector('parsererror')) doc = new DOMParser().parseFromString(text, 'text/html');
    return doc;
  }
  function htmlBlocks(doc) {
    const out = []; const body = doc.body || doc.documentElement; if (!body) return out;
    walk(body, out, false);
    if (!out.length) for (const l of (body.textContent || '').split(/\n+/)) { const t = norm(l); if (t) out.push(['p', t]); }
    return out.filter(b => b[1].length);
  }

  function parseHtml(str, name) {
    const doc = parseDoc(str, 'text/html');
    const blocks = htmlBlocks(doc);
    const title = norm((doc.querySelector('title') || {}).textContent || '') || name.replace(/\.[^.]+$/, '');
    return { title, author: '', dir: arabicRatio(blocks.map(b => b[1]).join(' ')) > 0.3 ? 'rtl' : 'ltr', sections: blocksToSections(blocks, title) };
  }

  async function parseEpub(buf, name) {
    if (!window.JSZip) throw new Error('تعذر تحميل أداة فك ملفات ePub، تأكد من الاتصال وحاول مجدداً');
    const zip = await JSZip.loadAsync(buf);
    const read = p => { const f = zip.file(p) || zip.file(decodeURIComponent(p)); return f ? f.async('string') : Promise.resolve(null); };
    const container = await read('META-INF/container.xml');
    if (!container) throw new Error('الملف ليس كتاب ePub صالحاً');
    const opfPath = parseDoc(container, 'application/xml').querySelector('rootfile').getAttribute('full-path');
    const base = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';
    const opf = parseDoc(await read(opfPath), 'application/xml');
    const meta = tag => { const el = opf.getElementsByTagName('dc:' + tag)[0] || opf.getElementsByTagName(tag)[0]; return el ? norm(el.textContent) : ''; };
    const manifest = {}; let navHref = null, ncxHref = null;
    for (const it of opf.getElementsByTagName('item')) {
      manifest[it.getAttribute('id')] = it.getAttribute('href');
      if ((it.getAttribute('properties') || '').includes('nav')) navHref = it.getAttribute('href');
      if (it.getAttribute('media-type') === 'application/x-dtbncx+xml') ncxHref = it.getAttribute('href');
    }
    const resolve = h => { const parts = (base + h.split('#')[0]).split('/'); const st = []; for (const p of parts) { if (p === '..') st.pop(); else if (p !== '.') st.push(p); } return st.join('/'); };
    // chapter titles from nav / ncx
    const titles = {};
    try {
      if (navHref) { const nav = parseDoc(await read(resolve(navHref)), 'application/xhtml+xml'); const navBase = resolve(navHref).replace(/[^/]*$/, ''); for (const a of nav.querySelectorAll('a[href]')) { const full = (navBase + a.getAttribute('href').split('#')[0]).split('/').reduce((s, p) => { if (p === '..') s.pop(); else if (p !== '.') s.push(p); return s; }, []).join('/'); if (!titles[full]) titles[full] = norm(a.textContent); } }
      else if (ncxHref) { const ncx = parseDoc(await read(resolve(ncxHref)), 'application/xml'); const nb = resolve(ncxHref).replace(/[^/]*$/, ''); for (const np of ncx.getElementsByTagName('navPoint')) { const lab = np.getElementsByTagName('text')[0]; const ct = np.getElementsByTagName('content')[0]; if (lab && ct) { const full = (nb + ct.getAttribute('src').split('#')[0]).split('/').reduce((s, p) => { if (p === '..') s.pop(); else if (p !== '.') s.push(p); return s; }, []).join('/'); if (!titles[full]) titles[full] = norm(lab.textContent); } } }
    } catch (e) { /* titles are optional */ }
    const sections = []; let all = '';
    for (const ref of opf.getElementsByTagName('itemref')) {
      const href = manifest[ref.getAttribute('idref')]; if (!href) continue;
      const path = resolve(href); const src = await read(path); if (!src) continue;
      const blocks = htmlBlocks(parseDoc(src, 'application/xhtml+xml'));
      if (!blocks.length) continue;
      all += blocks.slice(0, 20).map(b => b[1]).join(' ');
      const firstH = blocks.find(b => b[0] === 'h');
      sections.push({ t: (titles[path] || (firstH && firstH[1]) || ('القسم ' + (sections.length + 1))).slice(0, 80), b: blocks });
    }
    if (!sections.length) throw new Error('لم أجد نصاً داخل هذا الكتاب');
    const lang = meta('language');
    return { title: meta('title') || name.replace(/\.[^.]+$/, ''), author: meta('creator'), dir: (/^(ar|fa|ur|he)/i.test(lang) || arabicRatio(all) > 0.3) ? 'rtl' : 'ltr', sections: splitBig(sections) };
  }

  async function parseFile(file) {
    const name = file.name || 'كتاب';
    const ext = (name.split('.').pop() || '').toLowerCase();
    const buf = await file.arrayBuffer();
    let book;
    if (ext === 'epub') book = await parseEpub(buf, name);
    else if (ext === 'html' || ext === 'htm' || ext === 'xhtml') book = parseHtml(decodeText(buf), name);
    else if (ext === 'txt' || ext === 'md' || ext === 'markdown' || !ext) book = parseText(decodeText(buf), name, ext === 'md' || ext === 'markdown');
    else throw new Error('هذا النوع من الملفات غير مدعوم: ' + ext);
    if (!book.sections.length) throw new Error('الملف فارغ');
    book.v = 1;
    return book;
  }

  async function hashBook(book) {
    const s = book.title + '|' + book.sections.map(x => x.b.length + ':' + (x.b[0] ? x.b[0][1].slice(0, 40) : '')).join('|');
    const d = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(s));
    return Array.from(new Uint8Array(d)).slice(0, 8).map(x => x.toString(16).padStart(2, '0')).join('');
  }

  // Built-in guide so the reader opens with something to read
  const GUIDE = { v: 1, id: 'guide', title: 'دليل دفتري', author: 'كيف تستخدم القارئ', dir: 'rtl', builtin: true, sections: [
    { t: 'القراءة والتظليل', b: [
      ['h', 'القراءة والتظليل'],
      ['p', 'هذا كتاب قصير يشرح القارئ، فجرّب عليه كل شيء قبل أن تستورد كتبك. ما تكتبه هنا يُحفظ مثل أي كتاب آخر، وتستطيع حذفه متى شئت.'],
      ['p', 'اختر أداة التظليل من الشريط في الأعلى، ثم مرّر القلم على جملة. ستتظلل الكلمات كاملة، ويبقى التظليل في مكانه الصحيح حتى لو كبّرت الخط أو قرأت على جهاز آخر.'],
      ['p', 'للتظليل ثلاثة ألوان، ولكل لون معنى تختاره أنت: الأصفر للفكرة المهمة، والأزرق للتعريف، والأحمر للاعتراض أو السؤال. ستجد هذه المعاني في صفحة الحواشي عند التصفية.'],
      ['p', 'إذا لم يكن معك قلم، حدّد النص بإصبعك كما تفعل عادة، وستظهر لك أزرار الألوان لتظليله. وعلى الكمبيوتر حدّد بالفأرة.'],
      ['q', 'جرّب الآن: ظلّل هذه الجملة باللون الأصفر، ثم اضغط عليها لتكتب ملاحظة.'],
    ] },
    { t: 'القلم والهامش', b: [
      ['h', 'القلم والهامش'],
      ['p', 'بجانب النص عمود فارغ هو الهامش. اختر أداة القلم واكتب فيه بخط يدك، فكل ما تكتبه يرتبط بالفقرة التي بجانبه، ويتحرك معها إذا تغير حجم الخط.'],
      ['p', 'القلم يستجيب للضغط، فكلما ضغطت أكثر صار الخط أعرض. وأداة التظليل في الهامش ترسم خطاً عريضاً شفافاً تصلح للتحويط والأسهم.'],
      ['p', 'إذا استخدمت القلم فوق النص نفسه فإنه يسطّر الكلمات بدل أن يظللها. أما الممحاة فتمسح ما تمر عليه من كتابة الهامش ومن التظليل.'],
      ['p', 'وعلى الجوال يختفي الهامش لضيق الشاشة، وتظهر بجانب الفقرة علامة صغيرة إذا كتبت عندها شيئاً على الآيباد، فتضغطها لترى ما كتبت.'],
    ] },
    { t: 'راحة اليد', b: [
      ['h', 'راحة اليد'],
      ['p', 'الإصبع لا يكتب أبداً في هذا القارئ، فهو للتمرير والتقليب فقط، والقلم وحده يكتب ويظلل. لذلك تستطيع أن تسند يدك على الشاشة وأنت تكتب.'],
      ['p', 'وما دام القلم على الشاشة يتوقف التمرير باللمس، فلا تحرك راحتك الصفحة. وفي أسفل الهامش مساحة مرسومة لمسند الكف، واللمس فيها لا يُحتسب أبداً.'],
      ['p', 'ولأن آيباد الجيل التاسع لا يدعم النقر المزدوج على القلم، تجد الأدوات دائماً في الشريط. وللتراجع السريع انقر الشاشة بإصبعين.'],
    ] },
    { t: 'المكتبة والحواشي', b: [
      ['h', 'المكتبة والحواشي'],
      ['p', 'من المكتبة تستورد كتبك بصيغة PDF أو ePub أو ملفات النص. ملفات PDF تُفتح صفحاتٍ كما هي، وتكتب عليها بالقلم في أي مكان من الصفحة. وتستطيع أيضاً إنشاء دفتر بصفحات فارغة أو مسطّرة أو مربعات أو منقّطة.'],
      ['p', 'يُحفظ كل شيء في حسابك، فتجده على الآيباد والجوال والكمبيوتر ومعه كل ما كتبته.'],
      ['p', 'صفحة الحواشي تجمع كل ما ظللته وكتبته من كل الكتب، وتصفّيها حسب الكتاب أو اللون، وتنسخها نصاً لتضعها في أفكارك.'],
      ['p', 'وفي المرحلة القادمة نربط الحواشي بأفكارك البحثية وخريطة المذاهب في دفترك.'],
    ] },
  ] };

  window.Parse = { parseFile, hashBook, GUIDE };
})();
