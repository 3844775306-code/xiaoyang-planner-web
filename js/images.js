/* 小阳计划桌 · 图片存储
   图片压缩后放进 IndexedDB，任务里只保存图片 id，避免把 localStorage 撑爆。 */
(function () {
  "use strict";

  const XY = (window.XY = window.XY || {});
  const DB_NAME = "xiaoyang-planner";
  const STORE = "images";
  let dbPromise = null;

  function openDB() {
    return new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) {
        reject(new Error("当前浏览器不支持 IndexedDB，图片将无法保存。"));
        return;
      }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("图片库打开失败"));
    });
  }

  function db() {
    if (!dbPromise) {
      dbPromise = openDB().catch((err) => {
        dbPromise = null;
        throw err;
      });
    }
    return dbPromise;
  }

  async function put(id, dataUrl) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const tx = d.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(dataUrl, id);
      tx.oncomplete = () => resolve(id);
      tx.onerror = () => reject(tx.error || new Error("图片保存失败"));
      tx.onabort = () => reject(tx.error || new Error("图片保存被中止"));
    });
  }

  async function get(id) {
    if (!id) return null;
    const d = await db();
    return new Promise((resolve, reject) => {
      const tx = d.transaction(STORE, "readonly");
      const req = tx.objectStore(STORE).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async function remove(id) {
    if (!id) return;
    const d = await db();
    return new Promise((resolve, reject) => {
      const tx = d.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function getAll() {
    const d = await db();
    return new Promise((resolve, reject) => {
      const tx = d.transaction(STORE, "readonly");
      const req = tx.objectStore(STORE).getAll();
      const keyReq = tx.objectStore(STORE).getAllKeys();
      tx.oncomplete = () => {
        const values = req.result || [];
        const keys = keyReq.result || [];
        const map = {};
        keys.forEach((k, i) => { map[k] = values[i]; });
        resolve(map);
      };
      tx.onerror = () => reject(tx.error);
    });
  }

  async function clear() {
    const d = await db();
    return new Promise((resolve, reject) => {
      const tx = d.transaction(STORE, "readwrite");
      tx.objectStore(STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  function loadImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("这张图片读不出来")); };
      img.src = url;
    });
  }

  async function compressFile(file) {
    if (!file || !/^image\//.test(file.type || "")) throw new Error("只能添加图片文件。");
    if (file.size > 25 * 1024 * 1024) throw new Error("图片超过 25MB，请先压缩后再添加。");

    let source;
    let width;
    let height;
    try {
      source = await createImageBitmap(file, { imageOrientation: "from-image" });
      width = source.width;
      height = source.height;
    } catch (err) {
      source = await loadImage(file);
      width = source.naturalWidth;
      height = source.naturalHeight;
    }

    const maxDim = 1500;
    const scale = Math.min(1, maxDim / Math.max(width, height));
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(source, 0, 0, w, h);
    if (source.close) source.close();

    let dataUrl = canvas.toDataURL("image/webp", 0.82);
    if (!dataUrl.startsWith("data:image/webp")) dataUrl = canvas.toDataURL("image/jpeg", 0.82);
    return dataUrl;
  }

  XY.images = {
    async saveFile(file) {
      const dataUrl = await compressFile(file);
      const id = XY.util.uid("img");
      await put(id, dataUrl);
      return { id, dataUrl };
    },
    get,
    remove,
    getAll,
    clear,
    put,
    async importAll(map) {
      if (!map || typeof map !== "object") return 0;
      const entries = Object.entries(map).filter(([, v]) => typeof v === "string" && v.startsWith("data:image/"));
      for (const [id, dataUrl] of entries) {
        try { await put(id, dataUrl); } catch (err) { console.warn("恢复图片失败", id, err); }
      }
      return entries.length;
    },
  };
})();
