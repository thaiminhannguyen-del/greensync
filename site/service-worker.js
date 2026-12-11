/* GreenSync V2.1 PWA shell + Push inbox. No MQTT/camera requests cached. */
const CACHE_NAME = 'greensync-static-gs1-history-20261211-v15-netfirst';
const PUSH_LOG_CACHE = 'agrinova-push-log-v1';
const APP_SHELL = [
  './history.css', './history.js',
  './index.html', './styles.css', './v2.css', './weather-panel.css', './scripts.js', './ai-vision.js', './monitor-core.js', './monitor.js', './monitor.css', './v2-ui.js', './weather-panel.js', './gs3.css', './gs3.js', './gs-dark.css', './gs-prefs.js',
  './farm-config.js', './greensync-http.js', './greensync-status.js', './pwa.js', './push-config.js', './manifest.webmanifest',
  './favicon.ico', './logo.png', './icons/favicon-alert.png',
  './icons/icon-192.png', './icons/icon-512.png',
  './icons/icon-maskable-192.png', './icons/icon-maskable-512.png', './icons/apple-touch-icon-180.png'
];
const STATIC_PATHS = new Set(APP_SHELL.map((path) => new URL(path, self.location.href).pathname));
const HOME_URL = new URL('./index.html', self.location.href).href;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME)
    .then((cache) => cache.addAll(APP_SHELL))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((names) => Promise.all(names
      .filter((name) => (name.startsWith('agrinova-static-') || name.startsWith('greensync-static-')) && name !== CACHE_NAME)
      .map((name) => caches.delete(name))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.href.startsWith(self.registration.scope)) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request)
      .then((response) => {
        if (response.ok && (url.pathname.endsWith('/index.html') || url.pathname.endsWith('/bang-dieu-khien'))) {
          event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(HOME_URL, response.clone())));
        }
        return response;
      })
      .catch(() => caches.match(HOME_URL)));
    return;
  }
  // This public config changes after deploying the Worker; always check the network.
  if (url.pathname === new URL('./push-config.js', self.registration.scope).pathname) {
    event.respondWith(fetch(request, {cache:'no-store'}).catch(() => caches.match(request)));
    return;
  }
  // Do not cache requests outside the static app shell.
  if (!STATIC_PATHS.has(url.pathname)) return;
  // Network first, so a new deploy shows up on the next load; the cache is only the offline fallback.
  event.respondWith(fetch(request, {cache:'no-cache'})
    .then((response) => {
      if (response.ok && response.type === 'basic') {
        event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(request, response.clone())));
      }
      return response;
    })
    .catch(() => caches.match(request, {ignoreSearch:true})));
});

function parsePush(data) {
  let message = {};
  try { message = data?.json() || {}; } catch (_) { message = {body:'Có một cảnh báo mới.'}; }
  return {
    id: String(message.id || `push-${Date.now()}-${Math.random().toString(16).slice(2)}`),
    title: String(message.title || 'GreenSync · Cảnh báo nhà kính').slice(0,120),
    body: String(message.body || 'Có một thông báo mới.').slice(0,250),
    level: String(message.level || 'warning'),
    t: Date.now(),
  };
}
async function savePush(eventData) {
  const cache = await caches.open(PUSH_LOG_CACHE);
  const recordURL = new URL(`./_push_log/${encodeURIComponent(eventData.id)}`, self.registration.scope).href;
  await cache.put(recordURL, new Response(JSON.stringify(eventData), {headers: {'Content-Type':'application/json'}}));
  const keys = await cache.keys();
  if (keys.length > 90) await Promise.all(keys.slice(0,keys.length - 90).map((key) => cache.delete(key)));
}
async function readPushLog() {
  const cache = await caches.open(PUSH_LOG_CACHE);
  const keys = await cache.keys();
  const records = await Promise.all(keys.map(async (key) => {
    try {return await (await cache.match(key)).json();} catch (_) {return null;}
  }));
  return records.filter(Boolean);
}
self.addEventListener('push', (event) => {
  const payload = parsePush(event.data);
  event.waitUntil((async () => {
    try { await savePush(payload); } catch (error) { console.warn('Push cache unavailable:', error); }
    // Web Push always produces a visible OS notification (required on iOS).
    await self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: './icons/icon-192.png',
      badge: './icons/icon-192.png',
      tag: payload.id,
      data: {id:payload.id},
    });
    const openClients = await self.clients.matchAll({type:'window',includeUncontrolled:true});
    openClients.forEach((client) => client.postMessage({type:'agrinova:push',event:payload}));
  })());
});
self.addEventListener('message',(event) => {
  if (event.data?.type !== 'agrinova:sync-push') return;
  event.waitUntil(readPushLog().then((events) => event.source?.postMessage({type:'agrinova:push-backlog',events})));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const url=new URL('./index.html#notifications',self.registration.scope).href;
    const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const existing=clients.find((client) => client.url.startsWith(self.registration.scope));
    if(existing) { await existing.focus(); await existing.navigate?.(url); }
    else await self.clients.openWindow(url);
  })());
});
