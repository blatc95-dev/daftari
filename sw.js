// دفتري: يحفظ ملفات التطبيق على الجهاز ليعمل بدون إنترنت.
// عند تعديل أي ملف ارفع رقم الإصدار هنا حتى يحدّث المتصفح نسخته.
const VERSION = 'daftari-v5';
const FILES = [
  "./",
  "app.js",
  "config.js",
  "fonts/ThmanyahSans-400.woff2",
  "fonts/ThmanyahSans-500.woff2",
  "fonts/ThmanyahSans-700.woff2",
  "fonts/ThmanyahSerifDisplay-900.woff2",
  "fonts/ThmanyahSerifText-400.woff2",
  "freehand.js",
  "icons/apple-touch-icon.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-512.png",
  "index.html",
  "ink.js",
  "jszip.min.js",
  "manifest.webmanifest",
  "pages.js",
  "parse.js",
  "pdf.min.js",
  "pdf.worker.min.js",
  "prefs.js",
  "standard_fonts/FoxitDingbats.pfb",
  "standard_fonts/FoxitFixed.pfb",
  "standard_fonts/FoxitFixedBold.pfb",
  "standard_fonts/FoxitFixedBoldItalic.pfb",
  "standard_fonts/FoxitFixedItalic.pfb",
  "standard_fonts/FoxitSerif.pfb",
  "standard_fonts/FoxitSerifBold.pfb",
  "standard_fonts/FoxitSerifBoldItalic.pfb",
  "standard_fonts/FoxitSerifItalic.pfb",
  "standard_fonts/FoxitSymbol.pfb",
  "standard_fonts/LiberationSans-Bold.ttf",
  "standard_fonts/LiberationSans-BoldItalic.ttf",
  "standard_fonts/LiberationSans-Italic.ttf",
  "standard_fonts/LiberationSans-Regular.ttf",
  "store.js",
  "style.css",
  "supabase.js",
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== VERSION + '-fonts').map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // خطوط أميري ونسخ من Google: تُحفظ بعد أول تحميل
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(caches.open(VERSION + '-fonts').then(c => c.match(req).then(hit => hit || fetch(req).then(res => { if (res.ok || res.type === 'opaque') c.put(req, res.clone()); return res; }))));
    return;
  }
  if (url.origin !== location.origin) return;
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(hit => hit || fetch(req).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
    return res;
  }).catch(() => req.mode === 'navigate' ? caches.match('./') : Response.error())));
});
