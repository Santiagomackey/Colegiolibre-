const CACHE_VERSION = "colegiolibre-pwa-v108";
const APP_SHELL = [
  "/",
  "/404.html",
  "/styles.css",
  "/marketplace-layout.css",
  "/home-experience.css",
  "/mobile.css",
  "/chrome-theme.css",
  "/home-header.css",
  "/pwa.css",
  "/preferences.css",
  "/polish.css",
  "/script.js",
  "/mobile-ui.js",
  "/native-bridge.js",
  "/pwa.js",
  "/preferences.js",
  "/social-auth.js",
  "/auth-routing.js",
  "/site-header.js",
  "/site-header.css",
  "/alerts-enhancements.js",
  "/telemetry.js",
  "/products.js",
  "/vendor/supabase.js",
  "/images/colego-logo.svg",
  "/images/materiales.webp",
  "/images/icon-192.png",
  "/images/icon-512.png",
  "/images/icon-maskable-512.png",
  "/manifest.webmanifest"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("colegiolibre-pwa-") && key !== CACHE_VERSION)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("push", event => {
  const notice = event.data?.json() || {};
  const destination = new URL(notice.url || "/", self.location.origin);
  event.waitUntil(self.registration.showNotification(notice.title || "ColeGo", {
    body: notice.body || "",
    icon: "/images/colego-cart-192.png",
    tag: notice.id,
    data: {url: destination.origin === self.location.origin ? destination.href : "/"}
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const destination = new URL(
    event.notification.data?.url || "/",
    self.location.origin
  ).href;

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      const existing = clients.find((client) => client.url.startsWith(self.location.origin));
      if (existing) {
        existing.navigate(destination);
        return existing.focus();
      }
      return self.clients.openWindow(destination);
    })
  );
});

function offlinePage() {
  return new Response('<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ColeGo · Sin conexión</title><main style="font:1rem system-ui;margin:3rem auto;padding:1rem;max-width:30rem"><h1>Sin conexión</h1><p>Volvé a intentar cuando tengas conexión.</p><a href="">Reintentar</a></main></html>', {
    status: 503,
    headers: {"Content-Type":"text/html; charset=utf-8", "Cache-Control":"no-store"}
  });
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;

  // These five unparameterized routes are public, static HTML shells. Their
  // scripts still request account, message and catalog data at runtime.
  const tabShell = request.mode === "navigate" && !url.search &&
    ["/", "/explorar", "/publicar", "/mensajes", "/mas"].includes(url.pathname);
  const versionedAsset = ["style", "script"].includes(request.destination) &&
    /^\/[\w.-]+\.(?:css|js)$/.test(url.pathname) && url.searchParams.has("v");

  if ((tabShell || versionedAsset) && !["reload", "no-store"].includes(request.cache)) {
    const cache = caches.open(CACHE_VERSION);
    const cached = cache.then(store => store.match(request));
    const fresh = fetch(request, {cache:"no-cache"});
    // Revalidate in the background even on hits. A warm tab can render before
    // the network responds, and an explicit reload still uses the network.
    event.waitUntil(fresh.then(async response => {
      if (response.ok && !response.redirected &&
          !/no-store|private/i.test(response.headers.get("Cache-Control") || "") &&
          (!tabShell || /text\/html/i.test(response.headers.get("Content-Type") || ""))) {
        const copy = response.clone();
        await (await cache).put(request, copy);
      }
    }).catch(() => {}));
    event.respondWith(cached.then(hit => hit || fresh).catch(async () => {
      return tabShell ? offlinePage() : Response.error();
    }));
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request, {cache: "no-cache"})
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(async () => {
          const cachedPage = await caches.match(request);
          return cachedPage || offlinePage();
        })
    );
    return;
  }

  if (["style", "script"].includes(request.destination)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_VERSION);
      try {
        const response = await fetch(request, {cache: "no-cache"});
        if (response.ok) await cache.put(request, response.clone());
        return response;
      } catch (error) {
        const cached = await cache.match(request);
        if (cached) return cached;
        throw error;
      }
    })());
    return;
  }

  if (["image", "font"].includes(request.destination)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const network = fetch(request)
          .then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
            }
            return response;
          })
          .catch(() => cached);

        return cached || network;
      })
    );
  }
});
