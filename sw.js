/* 小阳计划桌 · 离线缓存
   静态资源优先走网络（保证更新），断网时回退到缓存。 */
"use strict";

const CACHE = "xiaoyang-planner-v20";
const SHELL = [
  "./",
  "./index.html",
  "./css/app.css",
  "./js/core.js",
  "./js/my-data.js",
  "./js/images.js",
  "./js/importer.js",
  "./js/calendar.js",
  "./js/editor.js",
  "./js/dialogs.js",
  "./js/wps.js",
  "./js/sync.js",
  "./js/cloud.js",
  "./js/app.js",
  "./manifest.webmanifest",
  "./assets/icon.svg",
  "./assets/icon-192.png",
  "./assets/icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL)).catch(() => {}).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        return response;
      })
      .catch(() => caches.match(request).then((cached) => cached || caches.match("./index.html")))
  );
});
