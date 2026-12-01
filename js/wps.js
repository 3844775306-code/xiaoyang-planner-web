/* 小阳计划桌 · WPS 日记本同步
   把日记写进本机 WPS 企业云盘同步文件夹里的「小阳日记本.xlsx」，
   由 WPS 客户端负责把本地文件上传到清华云盘。 */
(function () {
  "use strict";

  const XY = (window.XY = window.XY || {});
  let busy = false;

  function settings() { return XY.store.state.settings; }
  function hasDiaries() { return Object.keys(XY.store.state.diaries || {}).length > 0; }

  function notify() {
    try { window.dispatchEvent(new CustomEvent("xy-wps-status")); } catch (err) { /* 忽略 */ }
  }

  async function info() {
    try {
      const res = await fetch("./api/wps-info", { cache: "no-store" });
      if (!res.ok) return null;
      return await res.json();
    } catch (err) { return null; }
  }

  async function sync(opts) {
    opts = opts || {};
    const manual = !!opts.manual;
    if (busy) return { busy: true };
    if (!settings().wpsSyncEnabled && !manual) return { disabled: true };
    if (!hasDiaries()) {
      if (manual) XY.dialogs.toast("还没有日记可同步");
      return { empty: true };
    }
    busy = true;
    try {
      const res = await fetch("./api/wps-diary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ diaries: XY.store.state.diaries }),
        cache: "no-store",
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || data.ok === false) {
        throw new Error((data && data.error) || "写 WPS 日记本失败");
      }
      const s = settings();
      s.wpsLastAt = new Date().toISOString();
      s.wpsLastError = "";
      XY.store.save({ sync: false });
      notify();
      if (manual) {
        const added = Number(data.added) || 0;
        const updated = Number(data.updated) || 0;
        XY.dialogs.toast(`日记已写入 WPS：新增 ${added} 天，更新 ${updated} 天`);
      }
      return data;
    } catch (err) {
      const message = err.message || String(err);
      settings().wpsLastError = message;
      XY.store.save({ sync: false });
      notify();
      if (manual || !opts.silent) XY.dialogs.toast("WPS 同步失败：" + message);
      return { error: message };
    } finally {
      busy = false;
    }
  }

  async function importDiaries(opts) {
    opts = opts || {};
    const manual = !!opts.manual;
    const s = settings();
    if (!s.wpsImportEnabled && !manual) return { disabled: true };
    try {
      const res = await fetch("./api/wps-read", { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || data.ok === false) {
        throw new Error((data && data.error) || "读取 WPS 日记本失败");
      }
      const incoming = data.diaries || {};
      let added = 0;
      let filled = 0;
      Object.keys(incoming).forEach((date) => {
        const item = incoming[date];
        if (!item || typeof item !== "object") return;
        const old = XY.store.state.diaries[date];
        const hasOld = old && (old.text || old.feeling || old.weather || old.temp);
        if (hasOld) return;
        XY.store.state.diaries[date] = XY.model.normalizeDiary(item, date);
        if (old) filled += 1; else added += 1;
      });
      const total = added + filled;
      if (total) {
        s.wpsImportedAt = new Date().toISOString();
        s.wpsImportedCount = total;
        XY.store.save();
        if (window.APP) APP.refresh();
      }
      notify();
      if (manual) XY.dialogs.toast(total ? `已从 WPS 导入 ${total} 天日记` : "WPS 里没有新的日记");
      return { ok: true, added, filled, total, count: data.count };
    } catch (err) {
      const message = err.message || String(err);
      s.wpsLastError = message;
      XY.store.save({ sync: false });
      notify();
      if (manual) XY.dialogs.toast("WPS 导入失败：" + message);
      return { error: message };
    }
  }

  function init() {
    const s = settings();
    if (s.wpsImportEnabled && !s.wpsImportedAt) {
      setTimeout(() => { importDiaries({ manual: false }); }, 1800);
    }
  }

  XY.wps = {
    info,
    sync,
    importDiaries,
    init,
    status() {
      const s = settings();
      return {
        enabled: !!s.wpsSyncEnabled,
        busy,
        lastAt: s.wpsLastAt || "",
        lastError: s.wpsLastError || "",
      };
    },
  };
})();
