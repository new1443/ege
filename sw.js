const CACHE_NAME = "agri-realestate-v5";
const STATIC_ASSETS = [
  "/",
  "/index.html",
  "/manifest.json",
  "/css/style.css",
  "/js/app.js",
  "/js/config.js",
  "/js/supabaseClient.js",
  "/js/auth.js",
  "/js/theme.js",
  "/js/router.js",
  "/js/errorHandler.js",
  "/js/pagination.js",
  "/js/rentPricesRepo.js",
  "/js/search.js",
  "/js/tenant.js",
  "/js/reportModal.js",
  "/js/reportService.js",
  "/js/whatsappShare.js",
  "/js/calculator.js",
  "/js/calculatorTab.js",
  "/js/notes.js",
  "/js/account.js",
  "/js/onboarding.js",
  "/js/notifications.js",
  "/js/utils/debounce.js",
  "/js/utils/uiState.js",
  "/js/admin/index.js",
  "/js/admin/shared.js",
  "/js/admin/dashboard.js",
  "/js/admin/tenants.js",
  "/js/admin/areas.js",
  "/js/admin/violations.js",
  "/js/admin/documents.js",
  "/js/admin/rents.js",
  "/js/admin/payments.js",
  "/js/admin/users.js",
  "/js/admin/backups.js",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);

  // Network-first لأي طلب متعلق بـ Supabase (بيانات حية دائماً عند توفر الاتصال)
  if (url.hostname.endsWith("supabase.co")) {
    event.respondWith(
      fetch(event.request).catch(() => caches.match(event.request))
    );
    return;
  }

  // Cache-first للأصول الثابتة (CSS/JS/الصور)
  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request)
        .then((response) => {
          if (event.request.method === "GET" && response.ok) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return response;
        })
        .catch(() => cached);
    })
  );
});

// ------------------------------------------------------------
// إشعارات Push (js/notifications.js يُنشئ الاشتراك، وEdge Function
// "send-notifications" ترسل الحمولة عبر خدمة Push الخاصة بالمتصفح).
// هذا المستمع يعمل حتى لو كان التطبيق مغلقاً تماماً (ليس مجرد في الخلفية).
// ------------------------------------------------------------
self.addEventListener("push", (event) => {
  let payload = { title: "📅 تذكير استحقاق إيجار", body: "يوجد استحقاق قريب — افتح التطبيق للتفاصيل." };
  try {
    if (event.data) payload = { ...payload, ...event.data.json() };
  } catch (_) {
    // إن لم تكن الحمولة JSON صالحة، تُستخدم القيم الافتراضية أعلاه
  }

  const options = {
    body: payload.body,
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
    tag: payload.tag || "rent-due",
    dir: "rtl",
    lang: "ar",
    data: { url: payload.url || "/" },
  };

  event.waitUntil(self.registration.showNotification(payload.title, options));
});

// عند الضغط على الإشعار: يركّز نافذة التطبيق المفتوحة، أو يفتح واحدة جديدة
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || "/";

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientsList) => {
      for (const client of clientsList) {
        if ("focus" in client) {
          client.navigate(targetUrl).catch(() => {});
          return client.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
    })
  );
});
