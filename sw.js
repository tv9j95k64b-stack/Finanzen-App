/* Hält die App-Dateien für den Start ohne Netz bereit. Anfragen an GitHub laufen nie über den Zwischenspeicher. */
var CACHE = 'haushalt-1.4.1';
var DATEIEN = ['./', './index.html', './app.js', './manifest.webmanifest', './icon-180.png', './icon-192.png', './icon-512.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(DATEIEN); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (namen) {
    return Promise.all(namen.filter(function (n) { return n !== CACHE; }).map(function (n) { return caches.delete(n); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  /* Erst das Netz (damit Updates sofort ankommen), ohne Netz die gespeicherte Fassung. */
  e.respondWith(fetch(e.request).then(function (antwort) {
    if (antwort.ok) {
      var kopie = antwort.clone();
      caches.open(CACHE).then(function (c) { c.put(e.request, kopie); });
    }
    return antwort;
  }).catch(function () {
    return caches.match(e.request, { ignoreSearch: true }).then(function (t) { return t || caches.match('./index.html'); });
  }));
});
