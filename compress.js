/* compress.js — shrinks big PDFs before they go up to the account: each page is redrawn as a JPEG
   at screen-reading resolution and the pages are put back into a new PDF with the same page sizes,
   so highlights and ink stay where they were. The original file stays on the device that imported it. */
(function () {
  const MIN_SIZE = 20 * 1024 * 1024;   // smaller files go up as they are
  const MAX_W = 1400, MAX_H = 2000;    // pixels per page: sharp on an iPad screen
  const QUALITY = 0.6;

  let libP = null;
  function loadLib() {
    if (window.PDFLib) return Promise.resolve(window.PDFLib);
    if (libP) return libP;
    libP = new Promise((res, rej) => {
      const s = document.createElement('script'); s.src = 'pdf-lib.min.js';
      s.onload = () => window.PDFLib ? res(window.PDFLib) : rej(new Error('pdf-lib'));
      s.onerror = () => { libP = null; rej(new Error('pdf-lib')); };
      document.head.appendChild(s);
    });
    return libP;
  }
  const tick = () => new Promise(r => setTimeout(r, 0));
  const toJpeg = c => new Promise(r => c.toBlob(b => r(b), 'image/jpeg', QUALITY));

  // returns a smaller Blob, or null when the file is small or would not shrink enough
  async function pdf(file, onProgress) {
    if (!file || file.size < MIN_SIZE || !window.pdfjsLib) return null;
    const PDFLib = await loadLib();
    const src = await pdfjsLib.getDocument({ data: await file.arrayBuffer(), standardFontDataUrl: 'standard_fonts/', disableFontFace: true }).promise;
    const out = await PDFLib.PDFDocument.create();
    const canvas = document.createElement('canvas'); const ctx = canvas.getContext('2d');
    const n = src.numPages;
    try {
      for (let i = 1; i <= n; i++) {
        const page = await src.getPage(i);
        const vp1 = page.getViewport({ scale: 1 });
        const scale = Math.min(MAX_W / vp1.width, MAX_H / vp1.height, 3);
        const vp = page.getViewport({ scale });
        canvas.width = Math.max(1, Math.round(vp.width)); canvas.height = Math.max(1, Math.round(vp.height));
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport: vp }).promise;
        const jpg = await toJpeg(canvas);
        const img = await out.embedJpg(new Uint8Array(await jpg.arrayBuffer()));
        const p = out.addPage([vp1.width, vp1.height]);
        p.drawImage(img, { x: 0, y: 0, width: vp1.width, height: vp1.height });
        page.cleanup();
        onProgress && onProgress(i, n);
        if (i % 4 === 0) await tick();
      }
    } finally { canvas.width = 0; canvas.height = 0; try { src.destroy(); } catch (e) { /* ignore */ } }
    const bytes = await out.save({ useObjectStreams: true });
    const blob = new Blob([bytes], { type: 'application/pdf' });
    return blob.size < file.size * 0.8 ? blob : null;
  }

  window.Compress = { pdf, MIN_SIZE };
})();
