/* 小阳计划桌 · Supabase 云端（手机 / iPad / 网页版共用）
   仿照 clash-royale 的 cr_data(key, value) 存储：
   - 用空间码派生一个 Supabase 账号（通过现有 cr-auth Edge Function 开通）
   - 状态先用空间码做 AES-GCM 加密，再写入 cr_data
   - 同一空间码在电脑 / 手机 / iPad 上拉取同一份数据 */
(function () {
  "use strict";

  const XY = (window.XY = window.XY || {});
  const BASE = "https://oewvixujojsbqwxfnkfk.supabase.co";
  const KEY = "sb_publishable_ppeyEdIwDfUDkcrmTFBVjQ_6P8i64F3";
  const TABLE = "cr_data";
  const EDGE = BASE + "/functions/v1/cr-auth";
  const SESSION_KEY = "xy-supabase-session-v1";
  const SALT = "xiaoyang-planner-v1";
  let busy = false;
  let applying = false;
  let pushTimer = 0;
  let pollTimer = 0;
  let keyCache = null;
  let keySpace = "";

  function state() { return XY.store.state; }
  function settings() { return state().settings; }
  function space() { return String(settings().supabaseSpace || "").trim(); }
  function validSpace(value) { return /^[A-Za-z0-9._-]{8,64}$/.test(String(value || "").trim()); }

  function notify() {
    try { window.dispatchEvent(new CustomEvent("xy-cloud-status")); } catch (err) { /* 忽略 */ }
  }

  function enc() { return new TextEncoder(); }
  function dec() { return new TextDecoder(); }
  function hex(buffer) {
    return Array.from(new Uint8Array(buffer)).map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  async function sha256(text) {
    return hex(await crypto.subtle.digest("SHA-256", enc().encode(text)));
  }
  function b64(buffer) {
    let binary = "";
    const bytes = new Uint8Array(buffer);
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary);
  }
  function fromB64(text) {
    const binary = atob(text);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  async function getKey(currentSpace) {
    if (!window.crypto || !crypto.subtle) throw new Error("当前地址不是安全上下文，浏览器禁止加密；请用 HTTPS / GitHub Pages 打开");
    if (keyCache && keySpace === currentSpace) return keyCache;
    const material = await crypto.subtle.importKey("raw", enc().encode(currentSpace), "PBKDF2", false, ["deriveKey"]);
    keyCache = await crypto.subtle.deriveKey(
      { name: "PBKDF2", salt: enc().encode(SALT), iterations: 120000, hash: "SHA-256" },
      material,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
    keySpace = currentSpace;
    return keyCache;
  }

  async function encryptState(obj) {
    const currentSpace = space();
    const key = await getKey(currentSpace);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc().encode(JSON.stringify(obj)));
    return { v: 1, iv: b64(iv), cipher: b64(data) };
  }

  async function decryptState(payload) {
    if (!payload || !payload.iv || !payload.cipher) throw new Error("云端数据格式不对");
    const key = await getKey(space());
    const data = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromB64(payload.iv) },
      key,
      fromB64(payload.cipher)
    );
    return JSON.parse(dec().decode(data));
  }

  function loadSession() {
    try { return JSON.parse(localStorage.getItem(SESSION_KEY) || "null"); } catch (err) { return null; }
  }
  function saveSession(value) {
    try { localStorage.setItem(SESSION_KEY, JSON.stringify(value)); } catch (err) { /* 忽略 */ }
  }

  function credentials(currentSpace) {
    return (async () => {
      const hash = await sha256(currentSpace);
      const password = await sha256("pw:" + currentSpace);
      return {
        email: "xy_" + hash + "@login.xiaoyang.local",
        password: "xy_" + password,
      };
    })();
  }

  async function provision(currentSpace) {
    const { email, password } = await credentials(currentSpace);
    const res = await fetch(EDGE, {
      method: "POST",
      headers: { apikey: KEY, Authorization: "Bearer " + KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "provision-email", email, password }),
      cache: "no-store",
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || data.ok === false || !data.access_token) {
      throw new Error((data && (data.error || data.msg)) || "Supabase 账号开通失败");
    }
    const session = {
      space: currentSpace,
      email,
      access: data.access_token,
      refresh: data.refresh_token || "",
      expires: Date.now() + (Number(data.expires_in) || 3600) * 1000,
      userId: data.user_id || "",
    };
    saveSession(session);
    return session;
  }

  async function refreshSession(session) {
    if (!session || !session.refresh) throw new Error("没有刷新令牌");
    const res = await fetch(BASE + "/auth/v1/token?grant_type=refresh_token", {
      method: "POST",
      headers: { apikey: KEY, Authorization: "Bearer " + KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: session.refresh }),
      cache: "no-store",
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || !data.access_token) throw new Error("登录已过期");
    const next = {
      space: session.space,
      email: data.user && data.user.email ? data.user.email : session.email,
      access: data.access_token,
      refresh: data.refresh_token || session.refresh,
      expires: Date.now() + (Number(data.expires_in) || 3600) * 1000,
      userId: data.user && data.user.id ? data.user.id : session.userId,
    };
    saveSession(next);
    return next;
  }

  async function authToken(force) {
    const currentSpace = space();
    let session = loadSession();
    if (!session || session.space !== currentSpace) session = null;
    if (session && !force && session.access && session.expires > Date.now() + 60000) return session.access;
    if (session && session.refresh) {
      try {
        const next = await refreshSession(session);
        return next.access;
      } catch (err) {
        session = null;
      }
    }
    const next = await provision(currentSpace);
    return next.access;
  }

  async function api(path, opts, retry) {
    const token = await authToken(false);
    const headers = Object.assign({
      apikey: KEY,
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    }, (opts && opts.headers) || {});
    const res = await fetch(BASE + path, Object.assign({}, opts || {}, { headers, cache: "no-store" }));
    if (res.status === 401 && !retry) {
      await authToken(true);
      return api(path, opts, true);
    }
    return res;
  }

  function rowKey(currentSpace) {
    return "xy_state_" + currentSpace;
  }

  async function pullRemote() {
    const key = rowKey(space());
    const res = await api("/rest/v1/" + TABLE + "?select=value&key=eq." + encodeURIComponent(key), { method: "GET" });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error((data && data.message) || "读取 Supabase 失败");
    if (!Array.isArray(data) || !data.length) return null;
    const value = data[0].value;
    const stateValue = await decryptState(value);
    return { state: stateValue, updatedAt: value.updatedAt || "", rev: value.rev || 0 };
  }

  async function pushRemote() {
    if (!space()) throw new Error("先填空间码");
    const payload = await encryptState(state());
    const value = Object.assign(payload, {
      updatedAt: new Date().toISOString(),
      rev: (Number(settings().supabaseRev) || 0) + 1,
      device: /iPad|iPhone|Android/i.test(navigator.userAgent) ? "移动端" : "电脑",
    });
    const res = await api("/rest/v1/" + TABLE + "?on_conflict=key", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify([{ key: rowKey(space()), value }]),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(text || "上传 Supabase 失败");
    settings().supabaseRev = value.rev;
    settings().supabaseLastAt = value.updatedAt;
    settings().supabaseLastError = "";
    settings().supabaseConflict = false;
    settings().cloudDirty = false;
    XY.store.save({ sync: false });
    notify();
    return { rev: value.rev, updatedAt: value.updatedAt };
  }

  async function applyRemote(remote, silent) {
    if (!remote || !remote.state) return false;
    applying = true;
    try {
      const local = settings();
      const incoming = XY.store.normalize(remote.state);
      incoming.settings.supabaseEnabled = local.supabaseEnabled;
      incoming.settings.supabaseSpace = local.supabaseSpace;
      incoming.settings.supabaseLastAt = remote.updatedAt || new Date().toISOString();
      incoming.settings.supabaseRev = Number(remote.rev) || 0;
      incoming.settings.supabaseLastError = "";
      incoming.settings.supabaseConflict = false;
      incoming.settings.cloudDirty = false;
      // 视图/日期是设备本地状态，不跨端强制跳转。
      incoming.settings.view = local.view;
      incoming.settings.anchor = local.anchor;
      XY.store.state = incoming;
      XY.store.save({ sync: false });
      if (window.APP) {
        APP.view = incoming.settings.view;
        APP.anchor = XY.util.parseYMD(incoming.settings.anchor) || XY.util.today();
        APP.refresh();
      }
      notify();
      if (!silent) XY.dialogs.toast("已从 Supabase 拉取云端数据");
      return true;
    } finally {
      applying = false;
    }
  }

  async function resolveConflict(remote, auto) {
    if (auto) {
      settings().supabaseConflict = true;
      settings().supabaseLastError = "云端和本机都有改动，等待你选择保留哪边";
      XY.store.save({ sync: false });
      notify();
      XY.dialogs.toast("Supabase 云端和本机都有改动；请到设置里选择保留哪边", {
        action: { label: "去同步", onClick: () => XY.dialogs.openSettings() },
      });
      return { conflict: true };
    }
    settings().supabaseConflict = false;
    settings().supabaseLastError = "";
    XY.store.save({ sync: false });
    notify();
    const pull = await XY.dialogs.confirm({
      title: "云端和本机都有改动",
      message: `云端更新于 ${remote.updatedAt || "未知时间"}。<br>“使用云端”会覆盖本机；取消后可以再选择上传本机。`,
      confirmText: "使用云端",
      danger: true,
    });
    if (pull) { await applyRemote(remote); return { pulled: true }; }
    const push = await XY.dialogs.confirm({
      title: "用本机覆盖云端？",
      message: "本机数据会覆盖 Supabase 中的同一空间；另一台设备未同步的修改会丢失。",
      confirmText: "上传本机",
      danger: true,
    });
    if (!push) return { cancelled: true };
    return await pushRemote();
  }

  async function syncNow(opts) {
    opts = opts || {};
    const auto = !!opts.auto;
    if (busy) return { busy: true };
    if (!settings().supabaseEnabled) return { disabled: true };
    if (!validSpace(space())) {
      if (!auto) XY.dialogs.toast("空间码至少 8 位，只能使用字母、数字、. _ -");
      return { invalid: true };
    }
    if (auto && settings().supabaseConflict) return { conflict: true };
    if (!auto) {
      settings().supabaseConflict = false;
      settings().supabaseLastError = "";
      XY.store.save({ sync: false });
    }
    busy = true;
    notify();
    try {
      await authToken(false);
      const remote = await pullRemote();
      const localDirty = !!settings().cloudDirty;
      if (!remote) return await pushRemote();
      const lastAt = settings().supabaseLastAt || "";
      const remoteNewer = !lastAt || String(remote.updatedAt) > String(lastAt);
      if (remoteNewer) {
        if (localDirty && lastAt) return await resolveConflict(remote, auto);
        await applyRemote(remote, auto);
        return { pulled: true };
      }
      if (localDirty) return await pushRemote();
      if (!auto) XY.dialogs.toast("Supabase 云端已是最新");
      return { upToDate: true };
    } catch (err) {
      settings().supabaseLastError = err.message || String(err);
      XY.store.save({ sync: false });
      if (!auto) XY.dialogs.toast("Supabase 同步失败：" + (err.message || err));
      return { error: err.message || String(err) };
    } finally {
      busy = false;
      notify();
    }
  }

  async function pullForce() {
    if (busy) return;
    busy = true;
    try {
      await authToken(false);
      const remote = await pullRemote();
      if (!remote) { XY.dialogs.toast("云端还没有数据"); return; }
      const ok = await XY.dialogs.confirm({
        title: "从 Supabase 覆盖本机？",
        message: "云端数据会覆盖本机当前数据；本机未上传的修改会丢失。",
        confirmText: "从云端拉取",
        danger: true,
      });
      if (ok) await applyRemote(remote);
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
      const ok = await XY.dialogs.confirm({
        title: "用本机覆盖 Supabase？",
        message: "本机数据会覆盖同一空间码的云端数据。",
        confirmText: "上传本机",
        danger: true,
      });
      if (ok) await pushRemote();
    } catch (err) {
      XY.dialogs.toast("上传失败：" + (err.message || err));
    } finally {
      busy = false;
      notify();
    }
  }

  function schedulePush() {
    if (!settings().supabaseEnabled || !space() || applying) return;
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(() => {
      pushTimer = 0;
      if (document.hidden) return;
      syncNow({ auto: true });
    }, 1200);
  }

  function startPolling() {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(() => {
      if (!settings().supabaseEnabled || document.hidden) return;
      syncNow({ auto: true });
    }, 30000);
  }

  function init() {
    try {
      let saved = "";
      try { saved = localStorage.getItem("xy-cloud-space") || ""; } catch (err) { saved = ""; }
      if (!space() && validSpace(saved)) {
        settings().supabaseSpace = saved;
        settings().supabaseEnabled = true;
        XY.store.save({ sync: false });
      }
      if (space()) {
        try { localStorage.setItem("xy-cloud-space", space()); } catch (err) { /* 忽略 */ }
      }
      const match = /(?:^|[#&])space=([^&]+)/.exec(location.hash || "");
      if (match) {
        const value = decodeURIComponent(match[1]);
        if (validSpace(value) && !space()) {
          setSpace(value);
          settings().supabaseEnabled = true;
          XY.store.save({ sync: false });
        }
      }
    } catch (err) { /* 忽略 */ }
    window.addEventListener("xy-local-save", schedulePush);
    startPolling();
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && settings().supabaseEnabled) syncNow({ auto: true });
    });
    if (settings().supabaseEnabled && space()) {
      setTimeout(() => syncNow({ auto: true }), 1600);
    }
  }

  function setSpace(value) {
    const next = String(value || "").trim();
    if (!validSpace(next)) return false;
    settings().supabaseSpace = next;
    try { localStorage.setItem("xy-cloud-space", next); } catch (err) { /* 忽略 */ }
    settings().supabaseLastAt = "";
    settings().supabaseRev = 0;
    settings().supabaseLastError = "";
    settings().supabaseConflict = false;
    settings().cloudDirty = true;
    keyCache = null;
    keySpace = "";
    XY.store.save({ sync: false });
    notify();
    return true;
  }

  function setEnabled(value) {
    settings().supabaseEnabled = !!value;
    XY.store.save({ sync: false });
    notify();
    if (value) setTimeout(() => syncNow({ auto: false }), 200);
  }

  XY.cloud = {
    init,
    syncNow,
    pullForce,
    pushForce,
    setSpace,
    setEnabled,
    validSpace,
    status() {
      const s = settings();
      return {
        enabled: !!s.supabaseEnabled,
        space: s.supabaseSpace || "",
        rev: Number(s.supabaseRev) || 0,
        lastAt: s.supabaseLastAt || "",
        dirty: !!s.cloudDirty,
        error: s.supabaseLastError || "",
        conflict: !!s.supabaseConflict,
        busy,
      };
    },
  };
})();
