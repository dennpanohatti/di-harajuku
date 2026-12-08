'use strict';

const CACHE = 'lunch-display-rebuilt-5';
const scope = self.registration.scope;
const assets = ['', 'style.css', 'qrcode.js', 'app.js', 'memo-cloud.svg', 'ZenMaruGothic-Medium.ttf', 'KleeOne-Regular.ttf', 'ZenOldMincho-Regular.ttf', 'season.png', 'icon-192.png', 'icon-512.png', 'manifest.webmanifest']
  .map(path => new URL(path, scope).href);

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(assets.map(url => new Request(url, {cache:'reload'})));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith('lunch-display-') && name !== CACHE) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('message', event => {
  if (event.data !== 'verify-lunch-assets' || !event.ports[0]) return;
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const results = await Promise.all(assets.map(url => cache.match(url)));
    event.ports[0].postMessage(results.every(Boolean));
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(scope)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const url = new URL(request.url);
    const start = new URL(scope);
    const isStart = url.pathname === start.pathname || url.pathname === new URL('index.html', scope).pathname;
    const response = await cache.match(request.mode === 'navigate' && isStart ? scope : request);
    if (!response) return fetch(request);
    if (request.mode !== 'navigate' || !response.redirected) return response;
    return new Response(response.body, {status:response.status, headers:response.headers});
  })());
});
