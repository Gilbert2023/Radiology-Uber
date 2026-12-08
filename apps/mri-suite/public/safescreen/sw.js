/* Offline support: cache the app shell and, at runtime, the OCR engine and language data. */
const CACHE = "safescreen-v2";
const SHELL = ["./", "index.html", "styles.css", "app.js", "engine.js", "store.js", "assets/logo.png", "assets/signa-scanner.webp", "manifest.webmanifest",
  "vendor/tesseract.min.js", "vendor/worker.min.js", "vendor/core/tesseract-core-simd-lstm.wasm.js", "vendor/core/tesseract-core-lstm.wasm.js", "vendor/lang/eng.traineddata.gz"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))); self.clients.claim(); });
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  // Only the app's own files are cached. API calls and form photos (patient data) always go to the network.
  const scope = new URL(self.registration.scope);
  const isAppFile = u.origin === scope.origin && u.pathname.startsWith(scope.pathname);
  const isFont = /^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname);
  if (e.request.method !== "GET" || !(isAppFile || isFont)) return;
  e.respondWith(
    fetch(e.request).then(r => {
      // Never cache a redirect (e.g. to the sign-in page when the session has expired).
      if (r.ok && !r.redirected && r.type !== "opaqueredirect") { const cp = r.clone(); caches.open(CACHE).then(c => c.put(e.request, cp)); }
      return r;
    }).catch(() => caches.match(e.request).then(m => m || (e.request.mode === "navigate" ? caches.match("index.html") : undefined)))
  );
});
