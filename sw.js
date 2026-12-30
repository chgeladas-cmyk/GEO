const CACHE_VERSION = "geo-v25-botao-servidor";
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const RUNTIME_CACHE = `${CACHE_VERSION}-runtime`;

const APP_SHELL = [
  "./",
  "./index.html",
  "./login.html",
  "./usuarios.html",
  "./app.css",
  "./default-data.js",
  "./app.js",
  "./state.js",
  "./storage.js",
  "./db.js",
  "./firebase-config.js",
  "./servidorAuth.js",
  "./ui.js",
  "./geolocation.js",
  "./voice.js",
  "./screenshot.js",
  "./excel.js",
  "./clipboard.js",
  "./usuarios.js",
  "./authLocalService.js",
  "./auth-guard.js",
  "./connection.js",
  "./validation.js",
  "./draft.js",
  "./supervisor.html",
  "./supervisor.js",
  "./supervisorService.js",
  "./supervisorValidationService.js",
  "./bookService.js",
  "./bookExportService.js",
  "./manifest.webmanifest"
];

const LIBS = [
  "https://cdn.tailwindcss.com",
  "https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(STATIC_CACHE)
      .then(cache => cache.addAll(APP_SHELL.map(u => new Request(u, { cache: "reload" })))
        // Modelo do Book é opcional: se faltar, o resto instala mesmo assim.
        .then(() => cache.add("./BOOK_SUPERVISOR_CH_TELECOM.xlsx").catch(() => {}))
        // Uma biblioteca que falhe não impede a instalação.
        .then(() => Promise.all(LIBS.map(u => fetch(u, { mode: "no-cors" }).then(r => cache.put(u, r)).catch(() => {}))))
        // Módulos do Firebase precisam de CORS para serem importados depois, sem internet.
        .then(() => Promise.all(["app", "auth", "firestore"].map(m => cache.add(`https://www.gstatic.com/firebasejs/13.5.1/firebase-${m}.js`).catch(() => {})))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(key => key !== STATIC_CACHE && key !== RUNTIME_CACHE)
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  const sameOrigin = url.origin === self.location.origin;
  // Chamadas do Firebase vão direto à rede: nunca são guardadas em cache.
  if (url.hostname.endsWith(".googleapis.com")) return;

  // Navegação: tenta rede para receber atualizações; em caso de falha usa o app salvo.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then(response => {
          const copy = response.clone();
          caches.open(RUNTIME_CACHE).then(cache => cache.put(request, copy));
          return response;
        })
        .catch(() => caches.match(request).then(cached => cached || caches.match("./index.html")))
    );
    return;
  }

  // Recursos locais: cache-first para permitir uso offline.
  if (sameOrigin) {
    event.respondWith(
      caches.match(request).then(cached => {
        if (cached) return cached;
        return fetch(request).then(response => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(RUNTIME_CACHE).then(cache => cache.put(request, copy));
          }
          return response;
        });
      })
    );
    return;
  }

  // CDNs: rede primeiro; depois usa eventual cópia armazenada.
  event.respondWith(
    fetch(request)
      .then(response => {
        const copy = response.clone();
        caches.open(RUNTIME_CACHE).then(cache => cache.put(request, copy));
        return response;
      })
      .catch(() => caches.match(request))
  );
});
