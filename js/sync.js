/* 小阳计划桌 · 多端同步
   同一台电脑上的 Node 服务按“房间码”保存一份快照；
   手机 / iPad / 电脑打开同一个地址后，用相同房间码拉取或上传。
   冲突时不自动覆盖：由用户选择保留云端还是本机。 */
(function () {
  "use strict";

  const XY = (window.XY = window.XY || {});
  const U = XY.util;
  let busy = false;
  let autoPaused = false;
  let autoTimer = null;
  let networkCache = null;

  function state() { return XY.store.state; }
  function settings() { return state().settings; }
  function room() { return String(settings().syncRoom || "xiaoyang"); }
  function apiBase() { return "./api/sync?room=" + encodeURIComponent(room()); }

  function deviceName() {
    const ua = navigator.userAgent || "";
    if (/iPad/i.test(ua)) return "iPad";
    if (/iPhone/i.test(ua)) return "iPhone";
    if (/Android/i.test(ua)) return "Android";
    if (/Macintosh/i.test(ua)) return "Mac";
    if (/Windows/i.test(ua)) return "Windows";
    return "浏览器";
  }

  function validateRoom(value) {
    return /^[a-zA-Z0-9_-]{2,40}$/.test(String(value || "").trim());
  }

  function setRoom(value) {
    const next = String(value || "").trim().toLowerCase();
    if (!validateRoom(next)) return false;
    const s = settings();
    if (s.syncRoom === next) return true;
    s.syncRoom = next;
    s.syncRev = 0;
    s.syncDirty = true;
    s.syncLastAt = "";
    saveLocalOnly();
    notify();
    return true;
  }

  function saveLocalOnly() { XY.store.save({ sync: false }); }

  function notify() {
    try { window.dispatchEvent(new CustomEvent("xy-sync-status")); } catch (err) { /* 忽略 */ }
  }

  function setEnabled(value) {
    settings().syncEnabled = !!value;
    saveLocalOnly();
    notify();
    if (value) {
      autoPaused = false;
      setTimeout(() => smart({ auto: false }), 120);
    }
  }

  function setAuto(value) {
    settings().syncAuto = !!value;
    saveLocalOnly();
    notify();
  }

  async function fetchRemote() {
    const res = await fetch(apiBase(), { cache: "no-store" });
    if (!res.ok) throw new Error("同步服务返回 " + res.status);
    const data = await res.json();
    if (!data || data.ok === false) throw new Error((data && data.error) || "同步服务不可用");
    return data;
  }

  async function collectImages() {
    let all = {};
    try { all = await XY.images.getAll(); } catch (err) { all = {}; }
    const refs = new Set();
    state().tasks.forEach((task) => {
      (task.imageIds || []).forEach((id) => refs.add(id));
    });
    const out = {};
    refs.forEach((id) => { if (all[id]) out[id] = all[id]; });
    return out;
  }

  async function push(baseRev, opts) {
    opts = opts || {};
    const images = await collectImages();
    const body = {
      room: room(),
      baseRev: Number(baseRev) || 0,
      device: deviceName(),
      state: state(),
      images,
    };
    const res = await fetch(apiBase(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    let data = null;
    try { data = await res.json(); } catch (err) { data = null; }
    if (res.status === 409 && data && data.conflict) return { conflict: true, remote: data };
    if (!res.ok || !data || data.ok === false) {
      throw new Error((data && data.error) || "上传失败（" + res.status + "）");
    }
    const s = settings();
    s.syncRev = Number(data.rev) || s.syncRev;
    s.syncLastAt = data.savedAt || new Date().toISOString();
    s.syncDirty = false;
    saveLocalOnly();
    notify();
    if (!opts.silent) XY.dialogs.toast(`本机已上传 · 云端第 ${s.syncRev} 版`);
    return { ok: true, rev: s.syncRev };
  }

  async function applyRemote(remote, opts) {
    opts = opts || {};
    if (!remote || !remote.state) return false;
    const local = settings();
    const incoming = XY.store.normalize(remote.state);
    incoming.settings.syncEnabled = local.syncEnabled;
    incoming.settings.syncAuto = local.syncAuto;
    incoming.settings.syncRoom = local.syncRoom;
    incoming.settings.syncDeviceId = local.syncDeviceId;
    incoming.settings.syncRev = Number(remote.rev) || 0;
    incoming.settings.syncDirty = false;
    incoming.settings.syncLastAt = remote.savedAt || new Date().toISOString();
    incoming.settings.view = local.view;
    incoming.settings.anchor = local.anchor;
    XY.store.state = incoming;
    XY.store.save({ sync: false });
    if (remote.images && typeof remote.images === "object") {
      try { await XY.images.importAll(remote.images); } catch (err) { console.warn("同步图片失败", err); }
    }
    if (window.APP) {
      APP.view = incoming.settings.view;
      APP.anchor = U.parseYMD(incoming.settings.anchor) || U.today();
      APP.refresh();
    }
    notify();
    if (!opts.silent) XY.dialogs.toast(`已从云端更新 · 第 ${incoming.settings.syncRev} 版`);
    return true;
  }

  async function conflict(remote, auto) {
    if (auto) {
      if (!autoPaused) {
        autoPaused = true;
        XY.dialogs.toast("云端有更新，本机也有改动；自动同步已暂停，去设置里选保留哪边", {
          action: { label: "去同步", onClick: () => XY.dialogs.openSettings() },
        });
      }
      return { conflict: true };
    }
    const useRemote = await XY.dialogs.confirm({
      title: "云端和本机都有改动",
      message: `云端是第 <b>${Number(remote.rev)}</b> 版（${remote.device || "另一台设备"}）。<br>点“使用云端”会用云端覆盖本机；取消后可以再选择上传本机。`,
      confirmText: "使用云端",
      danger: true,
    });
    if (useRemote) {
      await applyRemote(remote);
      return { ok: true, pulled: true };
    }
    const useLocal = await XY.dialogs.confirm({
      title: "保留本机并上传？",
      message: "这会用本机数据覆盖云端当前版本。如果两边都有重要修改，建议先导出本机备份。",
      confirmText: "上传本机",
      danger: true,
    });
    if (!useLocal) return { cancelled: true };
    const result = await push(remote.rev);
    if (result.conflict) throw new Error("云端刚刚又更新了，请重试");
    return result;
  }

  async function smart(opts) {
    opts = opts || {};
    if (busy) return { busy: true };
    if (!settings().syncEnabled) {
      if (!opts.auto) XY.dialogs.toast("先打开多端同步");
      return { disabled: true };
    }
    if (!validateRoom(room())) {
      if (!opts.auto) XY.dialogs.toast("房间码只能包含字母、数字、- 和 _，2–40 位");
      return { invalid: true };
    }
    if (!opts.auto) autoPaused = false;
    busy = true;
    notify();
    try {
      const remote = await fetchRemote();
      const localRev = Number(settings().syncRev) || 0;
      if (!remote.state) {
        return await push(remote.rev || 0, { silent: opts.auto });
      }
      if (remote.rev > localRev) {
        if (!settings().syncDirty) {
          await applyRemote(remote, { silent: opts.auto });
          return { ok: true, pulled: true };
        }
        return await conflict(remote, !!opts.auto);
      }
      if (remote.rev < localRev) {
        return await push(remote.rev, { silent: opts.auto });
      }
      if (settings().syncDirty) return await push(localRev, { silent: opts.auto });
      if (!opts.auto) XY.dialogs.toast("已经是最新版本");
      return { ok: true, upToDate: true };
    } catch (err) {
      if (!opts.auto) XY.dialogs.toast("同步失败：" + (err.message || err));
      return { error: err };
    } finally {
      busy = false;
      notify();
    }
  }

  async function pullForce() {
    if (busy) return;
    busy = true;
    try {
      const remote = await fetchRemote();
      if (!remote.state) { XY.dialogs.toast("云端还没有数据"); return; }
      const ok = await XY.dialogs.confirm({
        title: "从云端覆盖本机？",
        message: `云端第 <b>${remote.rev}</b> 版会覆盖本机当前数据。本机没有上传的修改会丢失，建议先导出备份。`,
        confirmText: "从云端拉取",
        danger: true,
      });
      if (!ok) return;
      await applyRemote(remote);
    } catch (err) {
      XY.dialogs.toast("拉取失败：" + (err.message || err));
    } finally {
      busy = false;
      notify();
    }
  }

  async function pushForce() {
    if (busy) return;
    busy = true;
    try {
      const remote = await fetchRemote();
      const ok = await XY.dialogs.confirm({
        title: "用本机覆盖云端？",
        message: `本机数据会写为云端第 <b>${Number(remote.rev) + 1}</b> 版，另一台设备的未同步修改会被覆盖。`,
        confirmText: "上传本机",
        danger: true,
      });
      if (!ok) return;
      const result = await push(remote.rev || 0, { silent: false });
      if (result.conflict) throw new Error("云端刚刚又更新了，请重试");
    } catch (err) {
      XY.dialogs.toast("上传失败：" + (err.message || err));
    } finally {
      busy = false;
      notify();
    }
  }

  async function network() {
    if (networkCache) return networkCache;
    try {
      const res = await fetch("./api/network", { cache: "no-store" });
      if (!res.ok) return null;
      networkCache = await res.json();
      return networkCache;
    } catch (err) {
      return null;
    }
  }

  function startAuto() {
    if (autoTimer) clearInterval(autoTimer);
    autoTimer = setInterval(() => {
      if (!settings().syncEnabled || !settings().syncAuto) return;
      if (document.hidden || autoPaused) return;
      smart({ auto: true });
    }, 25000);
  }

  function init() {
    startAuto();
    document.addEventListener("visibilitychange", () => {
      if (document.hidden || !settings().syncEnabled || !settings().syncAuto || autoPaused) return;
      smart({ auto: true });
    });
    window.addEventListener("online", () => {
      if (settings().syncEnabled && settings().syncAuto && !autoPaused) smart({ auto: true });
    });
    if (settings().syncEnabled) {
      setTimeout(() => smart({ auto: true }), 1800);
    }
  }

  XY.sync = {
    init,
    smart,
    pullForce,
    pushForce,
    fetchRemote,
    applyRemote,
    collectImages,
    network,
    setRoom,
    setEnabled,
    setAuto,
    validateRoom,
    deviceName,
    status() {
      const s = settings();
      return {
        enabled: !!s.syncEnabled,
        auto: !!s.syncAuto,
        room: s.syncRoom,
        rev: Number(s.syncRev) || 0,
        dirty: !!s.syncDirty,
        lastAt: s.syncLastAt || "",
        busy,
        autoPaused,
      };
    },
  };
})();
