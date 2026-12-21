/*
 * Service worker: tiene l'app in cache (parte anche senza campo) e mostra le notifiche
 * «stai ancora lavorando?» che manda GitHub Actions. VERSIONE e FILE li riscrive
 * tools/versione.mjs: se cambia un file cambia questo script e l'iPhone si aggiorna.
 * I dati non passano di qui: le chiamate a GitHub vanno sempre in rete.
 */
const VERSIONE = "tecnico-timer-1.1.0-f0d9525404";
const FILE = ["./","app.css","app.js","core/archivio.js","core/bozza.js","core/calcoli.js","core/geo.js","core/github.js","core/helvetica.js","core/luoghi.js","core/orario.js","core/pdf.js","core/report.js","core/resoconto-pdf.js","core/spese.js","core/store.js","core/sync.js","core/vapid.js","icons/icon-180.png","icons/icon-192.png","icons/icon-512.png","icons/icon-maskable-512.png","index.html","manifest.webmanifest","stato.js","ui/calendario.js","ui/dom.js","ui/domanda.js","ui/giornata.js","ui/impostazioni.js","ui/luoghi.js","ui/resoconti.js","ui/spese.js","ui/timer.js"];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(VERSIONE)
      .then((cache) => cache.addAll(FILE.map((f) => new Request(f, { cache: "reload" }))))
      .then(() => self.skipWaiting()),
  );
});

// Solo le cache vecchie di QUESTA app: sulla stessa origine (oshadha2010-cloud.github.io) c'è anche
// Repair Timer, che ha le sue e senza le quali non partirebbe senza campo.
const PREFISSO = "tecnico-timer-";
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((nomi) => Promise.all(nomi.filter((n) => n.startsWith(PREFISSO) && n !== VERSIONE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

// Prima la cache, poi la rete. Solo i file dell'app (stessa origine, GET).
// Se la cache è sparita (Repair Timer, sulla stessa origine, all'aggiornamento cancella le cache non sue)
// alla prima apertura con campo si rimette tutta, così la volta dopo l'app parte anche senza rete.
const URL_APP = new Set(FILE.map((f) => new URL(f, self.location).href));
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  if (req.mode === "navigate") {
    e.respondWith(caches.open(VERSIONE).then((c) => c.match("index.html")).then((r) => r || fetch(req)));
    e.waitUntil(caches.open(VERSIONE)
      .then(async (c) => { if (!(await c.match("index.html"))) await c.addAll(FILE); })
      .catch(() => {}));
    return;
  }
  e.respondWith(caches.open(VERSIONE).then((c) => c.match(req, { ignoreSearch: true }).then((r) => r || fetch(req).then((res) => {
    const chiave = req.url.split(/[?#]/)[0];
    if (res.ok && res.type === "basic" && URL_APP.has(chiave)) c.put(chiave, res.clone()).catch(() => {});
    return res;
  }))));
});

// Notifica push (iOS 16.4+, app nella schermata Home): va sempre mostrata.
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { testo: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.titolo || "Tecnico Timer", {
    body: d.testo || "Stai ancora lavorando?",
    tag: d.tag || "domanda",
    renotify: true,
    icon: "icons/icon-192.png",
    badge: "icons/icon-192.png",
    data: { url: d.url || "./?domanda=1", tipo: d.tipo || "domanda" },
  }));
});

// Tocco sulla notifica: apre l'app (o la porta davanti) sulla domanda o sulle spese del giorno.
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  // si apre solo dentro l'app: un indirizzo di un altro sito nel messaggio non vale
  let url = new URL(e.notification.data?.url || "./?domanda=1", self.registration.scope);
  if (url.origin !== self.location.origin || !url.href.startsWith(self.registration.scope)) url = new URL("./?domanda=1", self.registration.scope);
  url = url.href;
  // matchAll dà tutte le finestre della stessa origine, anche quelle di Repair Timer: si usano solo
  // quelle di questa app (dentro il suo scope), altrimenti se ne apre una nuova
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((finestre) => {
    for (const f of finestre) {
      if (!String(f.url || "").startsWith(self.registration.scope)) continue;
      if ("focus" in f) { f.postMessage({ tipo: e.notification.data?.tipo === "spese" ? "spese" : "domanda", url }); return f.focus(); }
    }
    return self.clients.openWindow(url);
  }));
});
