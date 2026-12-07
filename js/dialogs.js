/* 小阳计划桌 · 弹窗：设置、课表导入、确认、图片灯箱、Toast */
(function () {
  "use strict";

  const XY = (window.XY = window.XY || {});
  const U = XY.util;
  const M = XY.model;
  const E = U.escapeHTML;
  const modalRoot = () => document.getElementById("modalRoot");

  function icon(name) { return `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`; }

  /* ------------------------------------------------------------------ *
   * Toast
   * ------------------------------------------------------------------ */

  function toast(message, opts) {
    const root = document.getElementById("toastRoot");
    if (!root) return;
    const el = document.createElement("div");
    el.className = "toast";
    el.innerHTML = `${XY.calendar.sunSVG("toast-sun")}<span class="toast-text"></span>`;
    el.querySelector(".toast-text").textContent = message;
    if (opts && opts.action) {
      const btn = document.createElement("button");
      btn.className = "toast-action";
      btn.textContent = opts.action.label;
      btn.addEventListener("click", () => {
        try { opts.action.onClick(); } finally { dismiss(); }
      });
      el.appendChild(btn);
    }
    root.appendChild(el);
    while (root.children.length > 3) root.firstElementChild.remove();
    let gone = false;
    function dismiss() {
      if (gone) return;
      gone = true;
      el.classList.add("is-leaving");
      setTimeout(() => el.remove(), 220);
    }
    setTimeout(dismiss, opts && opts.action ? 7000 : 3600);
  }

  /* ------------------------------------------------------------------ *
   * Modal 基础
   * ------------------------------------------------------------------ */

  function mountModal(html, className, opts) {
    opts = opts || {};
    const root = document.createElement("div");
    root.className = "modal-layer";
    root.innerHTML = `<div class="modal-scrim"></div><div class="modal ${className || ""}" role="dialog" aria-modal="true">${html}</div>`;
    modalRoot().appendChild(root);
    requestAnimationFrame(() => root.classList.add("is-open"));
    let closing = false;

    function close() {
      if (!root.isConnected) return;
      root.classList.remove("is-open");
      document.removeEventListener("keydown", onKey);
      setTimeout(() => root.remove(), 240);
    }

    async function requestClose() {
      if (closing || !root.isConnected) return;
      if (!opts.onRequestClose) { close(); return; }
      closing = true;
      try {
        const proceed = await opts.onRequestClose();
        if (proceed !== false) close();
      } finally {
        closing = false;
      }
    }

    function onKey(e) {
      if (e.key !== "Escape") return;
      const layers = modalRoot().querySelectorAll(".modal-layer");
      if (layers[layers.length - 1] !== root) return;
      e.preventDefault();
      e.stopPropagation();
      requestClose();
    }
    document.addEventListener("keydown", onKey);
    root.addEventListener("click", (e) => {
      if (e.target.classList.contains("modal-scrim") || e.target.closest("[data-modal-close]")) requestClose();
    });
    return { root, close, requestClose };
  }

  /* ------------------------------------------------------------------ *
   * 确认框
   * ------------------------------------------------------------------ */

  function confirmDialog(opts) {
    opts = opts || {};
    return new Promise((resolve) => {
      const { root, close } = mountModal(`
        <div class="confirm-body">
          <div style="font-size:16px;font-weight:800;color:var(--ink);margin-bottom:6px">${E(opts.title || "确认操作")}</div>
          <div>${opts.message || ""}</div>
        </div>
        <div class="confirm-actions">
          <button class="btn btn-quiet" data-modal-close>取消</button>
          <button class="btn ${opts.danger ? "btn-danger" : "btn-primary"}" data-confirm>${E(opts.confirmText || "确认")}</button>
        </div>`, "confirm-modal");
      let done = false;
      function finish(value) {
        if (done) return;
        done = true;
        resolve(value);
        close();
      }
      root.querySelector("[data-confirm]").addEventListener("click", () => finish(true));
      root.querySelector(".modal-scrim").addEventListener("click", () => finish(false));
      root.querySelectorAll("[data-modal-close]").forEach((b) => b.addEventListener("click", () => finish(false)));
      root.addEventListener("keydown", (e) => { if (e.key === "Escape") finish(false); });
      setTimeout(() => root.querySelector("[data-confirm]").focus(), 50);
    });
  }

  function askSaveChanges(opts) {
    opts = opts || {};
    return new Promise((resolve) => {
      const { root, close } = mountModal(`
        <div class="confirm-body">
          <div style="font-size:16px;font-weight:800;color:var(--ink);margin-bottom:6px">${E(opts.title || "有未保存的修改")}</div>
          <div>${opts.message || "要保存刚才的修改吗？"}</div>
        </div>
        <div class="confirm-actions unsaved-actions">
          <button class="btn btn-quiet" data-unsaved-cancel>继续编辑</button>
          <button class="btn btn-danger" data-unsaved-discard>放弃修改</button>
          <button class="btn btn-primary" data-unsaved-save>保存</button>
        </div>`, "confirm-modal", {
        onRequestClose: () => { finish("cancel"); return false; },
      });
      let done = false;
      function finish(value) {
        if (done) return;
        done = true;
        resolve(value);
        close();
      }
      root.querySelector("[data-unsaved-save]").addEventListener("click", () => finish("save"));
      root.querySelector("[data-unsaved-discard]").addEventListener("click", () => finish("discard"));
      root.querySelector("[data-unsaved-cancel]").addEventListener("click", () => finish("cancel"));
      root.querySelector(".modal-scrim").addEventListener("click", () => finish("cancel"));
      setTimeout(() => root.querySelector("[data-unsaved-save]").focus(), 50);
    });
  }

  /* ------------------------------------------------------------------ *
   * 图片灯箱
   * ------------------------------------------------------------------ */

  function lightbox(src) {
    const el = document.createElement("div");
    el.className = "lightbox";
    el.innerHTML = `<img alt="任务图片预览"><button class="lightbox-close" aria-label="关闭">${icon("close")}</button>`;
    el.querySelector("img").src = src;
    document.body.appendChild(el);
    function close() {
      document.removeEventListener("keydown", onKey);
      el.remove();
    }
    function onKey(e) { if (e.key === "Escape") close(); }
    document.addEventListener("keydown", onKey);
    el.addEventListener("click", (e) => { if (e.target === el || e.target.closest(".lightbox-close")) close(); });
  }

  /* ------------------------------------------------------------------ *
   * 设置
   * ------------------------------------------------------------------ */

  function syncStatusHTML() {
    if (!XY.sync) return "同步模块未载入";
    const st = XY.sync.status();
    const rev = st.rev ? `云端第 ${st.rev} 版` : "云端还没有数据";
    const dirty = st.dirty ? "本机有未上传修改" : "已同步";
    let last = "还没同步过";
    if (st.lastAt) {
      const d = new Date(st.lastAt);
      if (!Number.isNaN(d.getTime())) {
        last = d.toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
      }
    }
    return `${st.busy ? "同步中… · " : ""}${rev} · ${dirty} · ${last}`;
  }

  window.addEventListener("xy-sync-status", () => {
    const el = document.querySelector("#syncStatus");
    if (el) el.textContent = syncStatusHTML();
  });

  function wpsStatusHTML() {
    if (!XY.wps) return "WPS 模块未载入";
    const s = XY.store.state.settings;
    if (s.wpsLastError) return "读取失败：" + s.wpsLastError;
    const last = s.wpsImportedAt ? new Date(s.wpsImportedAt).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "还没导入过";
    return `${s.wpsImportEnabled ? "启动时自动导入" : "手动导入"} · 已导入 ${Number(s.wpsImportedCount) || 0} 天 · ${last}`;
  }

  window.addEventListener("xy-wps-status", () => {
    const el = document.querySelector("#wpsStatus");
    if (el) el.textContent = wpsStatusHTML();
  });

  function cloudStatusHTML() {
    if (!XY.cloud) return "Supabase 模块未载入";
    const st = XY.cloud.status();
    if (!st.space) return "还没有设置空间码";
    const last = st.lastAt ? new Date(st.lastAt).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "还没同步过";
    if (st.error) return `⚠ ${st.error}`;
    return `${st.busy ? "同步中… · " : ""}${st.enabled ? "自动同步已开" : "自动同步已关"} · 云端第 ${st.rev} 版 · ${st.dirty ? "本机有改动" : "已同步"} · ${last}`;
  }

  window.addEventListener("xy-cloud-status", () => {
    const el = document.querySelector("#cloudStatus");
    if (el) el.textContent = cloudStatusHTML();
  });

  function fillWpsInfo(root) {
    if (!XY.wps) return;
    XY.wps.info().then((info) => {
      const el = root.querySelector("#wpsPath");
      if (!el || !info) return;
      el.textContent = info.path || "";
      el.title = info.exists ? "文件存在" : "文件不存在";
      if (!info.exists) el.textContent += "（文件不存在）";
      if (!info.script) el.textContent += "（缺少同步脚本）";
    }).catch(() => {});
  }

  function fillSyncNetwork(root) {
    if (!XY.sync) return;
    const el = root.querySelector("#syncNet");
    if (!el) return;
    XY.sync.network().then((net) => {
      if (!el.isConnected || !net) return;
      const urls = (net.lan || []).map((x) => x.url);
      if (urls.length) el.textContent = urls.join("  /  ");
      else el.textContent = net.local || location.origin;
    }).catch(() => {});
  }

  function reclassifyAllTasks() {
    let changed = 0;
    XY.store.state.tasks.forEach((task) => {
      const next = XY.classifyTask(task.title, task.notes, task.location);
      if (next && next !== task.typeId) {
        task.typeId = next;
        changed += 1;
      }
    });
    XY.store.save();
    return changed;
  }

  function openSettings() {
    const { root, close } = mountModal("", "is-wide");
    const state = XY.store.state;

    function bodyHTML() {
      const tasks = state.tasks;
      const longCount = tasks.filter((t) => t.mode === "long").length;
      const demoCount = tasks.filter((t) => t.demo).length;
      let bytes = 0;
      try { bytes = new Blob([JSON.stringify(state)]).size; } catch (err) { bytes = 0; }
      const size = bytes > 1024 * 1024 ? (bytes / 1024 / 1024).toFixed(2) + " MB" : Math.max(1, Math.round(bytes / 1024)) + " KB";
      const hidden = state.settings.hiddenTypes;
      const typeRows = state.types.map((t) => {
        const count = tasks.filter((x) => x.typeId === t.id).length;
        return `<div class="type-row">
          <input type="color" class="color-input" value="${t.color}" data-type-color="${E(t.id)}" aria-label="${E(t.name)}颜色">
          <input class="input" value="${E(t.name)}" data-type-name="${E(t.id)}" maxlength="10" aria-label="类型名称">
          <span class="count">${count}</span>
          <button class="btn btn-danger" data-act="delete-type" data-id="${E(t.id)}" ${state.types.length <= 1 ? "disabled" : ""} aria-label="删除类型">${icon("trash")}</button>
        </div>`;
      }).join("");

      return `<div class="modal-head">
        <div>
          <div class="modal-eyebrow">SETTINGS · 设置</div>
          <h2 class="modal-title">桌子底下的设置</h2>
          <p class="modal-sub">学期、类型、数据都保存在这台电脑上，不会上传。</p>
        </div>
        <button class="modal-close" data-modal-close aria-label="关闭">${icon("close")}</button>
      </div>
      <div class="modal-body">
        <section class="settings-section">
          <h3 class="section-title">${icon("calendar")}学期</h3>
          <div class="settings-row">
            <label class="field-label" for="setSemStart" style="min-width:88px">第 1 周周一</label>
            <input type="date" class="input" id="setSemStart" value="${E(state.settings.semesterStart)}" data-setting="semesterStart">
            <label class="field-label" for="setSemWeeks" style="margin-left:8px">学期周数</label>
            <input type="number" class="input" id="setSemWeeks" min="1" max="60" value="${state.settings.semesterWeeks}" data-setting="semesterWeeks" style="width:76px">
          </div>
          <p class="section-note">用来显示“第几周”，也让课表周次（如 1-16 周）落在正确的日期上。日期会自动对齐到当周周一。</p>
        </section>

        <section class="settings-section">
          <h3 class="section-title">${icon("note")}显示</h3>
          <div class="settings-row">
            <label class="field-label" for="fontFamily">字体</label>
            <select class="input" id="fontFamily">
              <option value="default" ${state.settings.fontFamily === "default" ? "selected" : ""}>系统默认</option>
              <option value="song" ${state.settings.fontFamily === "song" ? "selected" : ""}>宋体</option>
              <option value="kai" ${state.settings.fontFamily === "kai" ? "selected" : ""}>楷体</option>
              <option value="mono" ${state.settings.fontFamily === "mono" ? "selected" : ""}>等宽</option>
            </select>
            <label class="field-label" for="eventFontSize" style="margin-left:8px">任务文字</label>
            <select class="input" id="eventFontSize">
              <option value="small" ${state.settings.eventFontSize === "small" ? "selected" : ""}>小</option>
              <option value="normal" ${state.settings.eventFontSize === "normal" ? "selected" : ""}>标准</option>
              <option value="large" ${state.settings.eventFontSize === "large" ? "selected" : ""}>大</option>
              <option value="xlarge" ${state.settings.eventFontSize === "xlarge" ? "selected" : ""}>特大</option>
            </select>
          </div>
          <p class="section-note">只调整任务块 / 日记文字的字号和全站字体，不改变日历结构。</p>
        </section>

        <section class="settings-section">
          <h3 class="section-title">${icon("spark")}任务类型</h3>
          <p class="section-note">任务块的颜色由类型决定。改颜色或名称会立即作用到所有同类任务；删除类型时，任务会移到“成长”。</p>
          <div class="type-list">${typeRows}</div>
          <button class="btn" data-act="reclassify-types" style="align-self:flex-start">${icon("spark")}按标题智能重识别全部任务</button>
          <div class="type-add">
            <input type="color" class="color-input" id="newTypeColor" value="${U.TYPE_PALETTE[state.types.length % U.TYPE_PALETTE.length]}" aria-label="新类型颜色">
            <input class="input grow" id="newTypeName" placeholder="新类型名称，如：实验、社团" maxlength="10">
            <button class="btn" data-act="add-type">添加类型</button>
          </div>
        </section>

        <section class="settings-section" data-local-only>
          <h3 class="section-title">${icon("note")}WPS 日记本（导入）</h3>
          <p class="section-note">从 WPS 企业云盘里的「小阳日记本.xlsx」读取日记，填入 App 每天 1:00–6:00 的日记板。<b>只读，不会修改或上传你的表格。</b></p>
          <div class="sync-toggles">
            <label class="switch-row"><input type="checkbox" id="wpsImportEnabled" ${state.settings.wpsImportEnabled ? "checked" : ""}><span>启动时自动导入缺失日记</span></label>
          </div>
          <div class="data-actions">
            <button class="btn btn-primary" data-act="wps-import">${icon("download")}从 WPS 导入日记</button>
          </div>
          <div class="sync-status" id="wpsStatus">${wpsStatusHTML()}</div>
          <p class="section-note">文件：<code id="wpsPath">读取中…</code></p>
          <p class="section-note">已有 App 日记的日期会保留，不覆盖；只补充 WPS 里有、App 里还没有的日期。WPS 里的「今日思考 / 开心 / 感激 / 烦心 / 随笔 / 压力源」会合并成正文。</p>
        </section>

        <section class="settings-section">
          <h3 class="section-title">${icon("download")}数据</h3>
          <p class="section-note">已保存 ${tasks.length} 个任务（${longCount} 个长期）、${state.anniversaries.length} 个纪念日，约 ${size}。需要带走时导出 JSON 备份，文字和图片都会打包。</p>
          <div class="data-actions">
            <button class="btn" data-act="export-backup">${icon("download")}导出备份</button>
            <button class="btn" data-act="restore-backup">${icon("upload")}从备份恢复</button>
            <button class="btn" data-act="import-timetable">${icon("table")}导入课表</button>
            <button class="btn" data-act="anniversaries">${icon("gift")}纪念日</button>
            ${window.XY.myData ? `<button class="btn" data-act="load-my-data">${icon("spark")}载入内置日程</button>` : ""}
            ${demoCount ? `<button class="btn btn-danger" data-act="remove-demo">清除示例任务（${demoCount}）</button>` : ""}
            <button class="btn btn-danger" data-act="clear-all">清空全部数据</button>
          </div>
          <p class="section-note">${XY.store.storageOK ? "浏览器存储正常。备份是 JSON 文件，图片也会一起打包。" : "⚠ 浏览器本地存储不可用，当前修改可能不会被保存。"}</p>
          <input type="file" id="restoreFile" accept="application/json,.json" hidden>
        </section>

        <section class="settings-section">
          <h3 class="section-title">${icon("spark")}Supabase 云同步（手机 / iPad / 网页）</h3>
          <p class="section-note">仿照 clash-royale 的 <code>cr_data(key,value)</code>：状态先按空间码 AES-GCM 加密，再写入 Supabase。电脑、手机、iPad 填同一个空间码即可共用。空间码相当于密码，不要发给别人。</p>
          <p class="section-note">同步范围：任务、子任务、长期任务的单次修改、类型、纪念日、日记、学期开始日期/周数、类型筛选。图片仍只在本机。</p>
          <div class="sync-toggles">
            <label class="switch-row"><input type="checkbox" id="cloudEnabled" ${state.settings.supabaseEnabled ? "checked" : ""}><span>开启 Supabase 云同步</span></label>
          </div>
          <div class="sync-room-row">
            <label class="field-label" for="cloudSpace">空间码</label>
            <input class="input" id="cloudSpace" value="${E(state.settings.supabaseSpace || "")}" placeholder="至少 8 位，例如 xiaoyang-2026" maxlength="64" autocomplete="off" spellcheck="false">
            <button class="btn" data-act="cloud-save-space">保存</button>
          </div>
          <div class="sync-status" id="cloudStatus">${cloudStatusHTML()}</div>
          <div class="data-actions">
            <button class="btn btn-primary" data-act="cloud-sync">${icon("repeat")}立即同步</button>
            <button class="btn" data-act="cloud-pull">${icon("download")}从云端拉取</button>
            <button class="btn" data-act="cloud-push">${icon("upload")}上传本机</button>
          </div>
          <p class="section-note">加密数据写入 <code>cr_data</code>，图片仍只在本机 IndexedDB；网页版 / 手机 / iPad 用 GitHub Pages 打开时不需要电脑常开。</p>
        </section>

        <section class="settings-section">
          <h3 class="section-title">${icon("spark")}安装到手机 / iPad</h3>
          <p class="section-note">这是一套 PWA，可以像 App 一样添加到主屏幕；它不是 APK，也不需要应用商店。iPad / iPhone 用 Safari：分享 → 添加到主屏幕；Android 用 Chrome：菜单 → 安装应用。</p>
          <div class="data-actions">
            <button class="btn" data-act="install-app">${icon("download")}安装到桌面 / 主屏幕</button>
          </div>
          <p class="section-note">局域网 HTTP 地址通常只能添加书签，不能离线安装；要在手机上获得完整 PWA 安装和离线能力，需要 HTTPS 地址。</p>
        </section>

      </div>`;
    }

    function renderBody(keepScroll) {
      const body = root.querySelector(".modal-body");
      const scroll = keepScroll && body ? body.scrollTop : 0;
      root.querySelector(".modal").innerHTML = bodyHTML();
      if (keepScroll) {
        const nb = root.querySelector(".modal-body");
        if (nb) nb.scrollTop = scroll;
      }
      fillSyncNetwork(root);
      fillWpsInfo(root);
    }

    renderBody(false);
    root.classList.add("is-open");

    root.addEventListener("change", async (e) => {
      const target = e.target;
      if (target.id === "setSemStart") {
        const parsed = U.parseYMD(target.value);
        if (!parsed) return;
        const monday = U.startOfWeek(parsed);
        state.settings.semesterStart = U.ymd(monday);
        target.value = state.settings.semesterStart;
        XY.store.save();
        if (window.APP) APP.refresh();
        toast("学期起点已对齐到周一");
        return;
      }
      if (target.id === "setSemWeeks") {
        const n = U.clamp(parseInt(target.value, 10) || 20, 1, 60);
        state.settings.semesterWeeks = n;
        target.value = n;
        XY.store.save();
        if (window.APP) APP.refresh();
        return;
      }
      if (target.id === "fontFamily") {
        state.settings.fontFamily = target.value;
        XY.store.save();
        if (window.APP) APP.refresh();
        return;
      }
      if (target.id === "eventFontSize") {
        state.settings.eventFontSize = target.value;
        XY.store.save();
        if (window.APP) APP.refresh();
        return;
      }
      if (target.id === "syncEnabled") {
        XY.sync.setEnabled(target.checked);
        renderBody(true);
        return;
      }
      if (target.id === "syncAuto") {
        XY.sync.setAuto(target.checked);
        renderBody(true);
        return;
      }
      if (target.id === "wpsImportEnabled") {
        state.settings.wpsImportEnabled = target.checked;
        XY.store.save({ sync: false });
        renderBody(true);
        return;
      }
      if (target.id === "cloudEnabled") {
        XY.cloud.setEnabled(target.checked);
        renderBody(true);
        return;
      }
      if (target.hasAttribute("data-type-color")) {
        XY.store.updateType(target.getAttribute("data-type-color"), { color: target.value });
        if (window.APP) APP.refresh();
        return;
      }
      if (target.hasAttribute("data-type-name")) {
        XY.store.updateType(target.getAttribute("data-type-name"), { name: target.value });
        if (window.APP) APP.refresh();
        return;
      }
      if (target.id === "restoreFile") {
        const file = target.files && target.files[0];
        target.value = "";
        if (file) {
          const restored = await restoreBackup(file);
          if (restored) close();
        }
      }
    });

    root.addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-act]");
      if (!btn) return;
      const act = btn.getAttribute("data-act");
      if (act === "sync-save-room") {
        const input = root.querySelector("#syncRoom");
        const value = (input.value || "").trim();
        if (!XY.sync.validateRoom(value)) {
          toast("房间码只能包含字母、数字、- 和 _，2–40 位");
          input.focus();
          return;
        }
        XY.sync.setRoom(value);
        renderBody(true);
        toast("房间码已保存");
        return;
      }
      if (act === "install-app") {
        if (window.APP && APP.install) APP.install();
        return;
      }
      if (act === "cloud-save-space") {
        const input = root.querySelector("#cloudSpace");
        const value = (input.value || "").trim();
        if (!XY.cloud.validSpace(value)) {
          toast("空间码至少 8 位，只能使用字母、数字、. _ -");
          input.focus();
          return;
        }
        XY.cloud.setSpace(value);
        renderBody(true);
        toast("空间码已保存");
        return;
      }
      if (act === "cloud-sync") {
        await XY.cloud.syncNow({ auto: false });
        if (root.isConnected) renderBody(true);
        return;
      }
      if (act === "cloud-pull") {
        await XY.cloud.pullForce();
        if (root.isConnected) renderBody(true);
        return;
      }
      if (act === "cloud-push") {
        await XY.cloud.pushForce();
        if (root.isConnected) renderBody(true);
        return;
      }
      if (act === "wps-import") {
        await XY.wps.importDiaries({ manual: true });
        if (root.isConnected) renderBody(true);
        return;
      }
      if (act === "sync-now") {
        await XY.sync.smart({ auto: false });
        if (root.isConnected) renderBody(true);
        return;
      }
      if (act === "sync-pull") {
        await XY.sync.pullForce();
        if (root.isConnected) renderBody(true);
        return;
      }
      if (act === "sync-push") {
        await XY.sync.pushForce();
        if (root.isConnected) renderBody(true);
        return;
      }
      if (act === "copy-sync-url") {
        const el = root.querySelector("#syncNet");
        const text = el ? el.textContent : location.origin;
        try {
          await navigator.clipboard.writeText(text);
          toast("同步地址已复制");
        } catch (err) {
          toast("复制失败，请手动选中地址");
        }
        return;
      }
      if (act === "add-type") {
        const nameInput = root.querySelector("#newTypeName");
        const colorInput = root.querySelector("#newTypeColor");
        const name = (nameInput.value || "").trim();
        if (!name) { nameInput.focus(); toast("先给新类型起个名字"); return; }
        XY.store.addType(name, colorInput.value);
        if (window.APP) APP.refresh();
        renderBody(true);
        const ni = root.querySelector("#newTypeName");
        if (ni) ni.focus();
        toast("已添加类型「" + name + "」");
        return;
      }
      if (act === "reclassify-types") {
        const ok = await confirmDialog({
          title: "按标题重新识别所有任务？",
          message: "会根据任务标题、地点、备注里的关键词，把 116 条任务重新归到 8 个类型里；手动改过的类型也会被覆盖。",
          confirmText: "开始识别",
        });
        if (!ok) return;
        const changed = reclassifyAllTasks();
        if (window.APP) APP.refresh();
        renderBody(true);
        toast(`重新识别完成：${changed} 条任务换了类型`);
        return;
      }
      if (act === "delete-type") {
        const id = btn.getAttribute("data-id");
        const type = XY.store.typeById(id);
        const count = state.tasks.filter((t) => t.typeId === id).length;
        const fallback = state.types.find((t) => t.id === "growth" && t.id !== id) || state.types.find((t) => t.id !== id);
        const ok = await confirmDialog({
          title: "删除这个类型？",
          message: `「<b>${E(type.name)}</b>」下有 ${count} 个任务，删除后这些任务会移到「${E(fallback ? fallback.name : "成长")}」。`,
          confirmText: "删除类型",
          danger: true,
        });
        if (!ok) return;
        XY.store.deleteType(id);
        if (window.APP) APP.refresh();
        renderBody(true);
        toast("类型已删除");
        return;
      }
      if (act === "export-backup") {
        await exportBackup();
        return;
      }
      if (act === "restore-backup") {
        const input = root.querySelector("#restoreFile");
        if (input) input.click();
        return;
      }
      if (act === "import-timetable") {
        close();
        setTimeout(openImport, 160);
        return;
      }
      if (act === "anniversaries") {
        close();
        setTimeout(() => openAnniversaries(), 160);
        return;
      }
      if (act === "load-my-data") {
        if (!window.XY.myData) return;
        const ok = await confirmDialog({
          title: "载入内置日程？",
          message: "会用你导入的课表/任务替换当前全部任务和纪念日。建议先导出备份。",
          confirmText: "载入",
          danger: true,
        });
        if (!ok) return;
        const count = XY.store.applyMyData(XY.myData);
        if (window.APP) {
          APP.view = "week";
          APP.anchor = U.today();
          APP.refresh();
        }
        close();
        toast(`已载入 ${count} 条日程`);
        return;
      }
      if (act === "remove-demo") {
        XY.store.removeDemo();
        if (window.APP) APP.refresh();
        renderBody(true);
        toast("示例任务已清除");
        return;
      }
      if (act === "clear-all") {
        const ok = await confirmDialog({
          title: "清空所有任务？",
          message: "所有任务、长期安排和图片都会从本机删除，只保留类型和学期设置。<br><b>这个操作不可恢复。</b>",
          confirmText: "清空",
          danger: true,
        });
        if (!ok) return;
        XY.store.clearAll();
        try { await XY.images.clear(); } catch (err) { /* ignore */ }
        if (window.APP) APP.refresh();
        close();
        toast("计划桌已清空");
        return;
      }
    });
  }

  async function exportBackup() {
    let images = {};
    try {
      images = await XY.images.getAll();
    } catch (err) {
      console.warn("图片导出失败", err);
    }
    const payload = M.exportData();
    payload.images = images;
    const blob = new Blob([JSON.stringify(payload)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `小阳计划桌-备份-${U.todayStr()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast(Object.keys(images).length ? "备份已导出（含图片）" : "备份已导出");
  }

  async function restoreBackup(file) {
    let payload;
    try {
      payload = JSON.parse(await file.text());
    } catch (err) {
      toast("备份文件解析失败：" + err.message);
      return false;
    }
    if (!payload || !Array.isArray(payload.tasks)) {
      toast("这不是小阳计划桌的备份文件。");
      return false;
    }
    const ok = await confirmDialog({
      title: "恢复这份备份？",
      message: `备份里有 <b>${payload.tasks.length}</b> 个任务。恢复后会替换当前全部任务与类型。`,
      confirmText: "恢复",
      danger: true,
    });
    if (!ok) return false;
    try {
      M.importData(payload);
      if (payload.images) await XY.images.importAll(payload.images);
      if (window.APP) APP.refresh();
      toast(`已恢复 ${payload.tasks.length} 个任务`);
      return true;
    } catch (err) {
      toast("恢复失败：" + err.message);
      return false;
    }
  }

  /* ------------------------------------------------------------------ *
   * 日记 / 天气
   * ------------------------------------------------------------------ */

  const WEATHER_CN = [
    [0, "晴"], [1, "大致晴"], [2, "多云"], [3, "阴"],
    [45, "雾"], [48, "雾凇"],
    [51, "小毛毛雨"], [53, "毛毛雨"], [55, "大毛毛雨"],
    [56, "冻毛毛雨"], [57, "强冻毛毛雨"],
    [61, "小雨"], [63, "中雨"], [65, "大雨"],
    [66, "冻雨"], [67, "强冻雨"],
    [71, "小雪"], [73, "中雪"], [75, "大雪"], [77, "米雪"],
    [80, "小阵雨"], [81, "阵雨"], [82, "强阵雨"],
    [85, "小阵雪"], [86, "强阵雪"],
    [95, "雷阵雨"], [96, "雷阵雨伴冰雹"], [99, "强雷阵雨伴冰雹"],
  ];

  function weatherText(code) {
    const n = Number(code);
    if (!Number.isFinite(n)) return "";
    let best = "";
    WEATHER_CN.forEach(([c, name]) => { if (c <= n) best = name; });
    return best || "未知";
  }

  function defaultCoords() {
    return { lat: 39.9042, lon: 116.4074, name: "北京" };
  }

  function getCoords() {
    return new Promise((resolve) => {
      if (!navigator.geolocation || !window.isSecureContext) { resolve(defaultCoords()); return; }
      let done = false;
      const fallback = () => { if (!done) { done = true; resolve(defaultCoords()); } };
      const timer = setTimeout(fallback, 4000);
      try {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude, name: "" });
          },
          fallback,
          { enableHighAccuracy: false, timeout: 3500, maximumAge: 10 * 60 * 1000 }
        );
      } catch (err) { clearTimeout(timer); fallback(); }
    });
  }

  async function fetchWeather(dateStr) {
    const coords = await getCoords();
    const url = new URL("https://api.open-meteo.com/v1/forecast");
    url.searchParams.set("latitude", String(coords.lat));
    url.searchParams.set("longitude", String(coords.lon));
    url.searchParams.set("current", "temperature_2m,weather_code");
    url.searchParams.set("daily", "weather_code,temperature_2m_max,temperature_2m_min");
    url.searchParams.set("timezone", "auto");
    url.searchParams.set("start_date", dateStr);
    url.searchParams.set("end_date", dateStr);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    let res;
    try {
      res = await fetch(url.toString(), { cache: "no-store", signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) throw new Error("天气服务返回 " + res.status);
    const data = await res.json();
    const daily = data.daily || {};
    const idx = Array.isArray(daily.time) ? daily.time.indexOf(dateStr) : -1;
    const isToday = dateStr === U.todayStr();
    let weather = "";
    let temp = "";
    if (isToday && data.current) {
      weather = weatherText(data.current.weather_code);
      if (Number.isFinite(Number(data.current.temperature_2m))) {
        temp = Math.round(Number(data.current.temperature_2m)) + "°C";
      }
    }
    if (!weather && idx >= 0) weather = weatherText((daily.weather_code || [])[idx]);
    if (!temp && idx >= 0) {
      const min = (daily.temperature_2m_min || [])[idx];
      const max = (daily.temperature_2m_max || [])[idx];
      if (Number.isFinite(Number(min)) && Number.isFinite(Number(max))) {
        temp = Math.round(Number(min)) + "~" + Math.round(Number(max)) + "°C";
      }
    }
    if (!weather && !temp) throw new Error("没有查到这一天的天气");
    return { weather, temp, fallback: !coords.name };
  }

  function openDiary(dateStr) {
    const date = U.parseYMD(dateStr) ? dateStr : U.todayStr();
    const existing = XY.store.diaryFor(date) || { text: "", weather: "", temp: "", feeling: "", sleepStart: "", sleepEnd: "" };
    const { root, close, requestClose } = mountModal("", "", {
      onRequestClose: () => handleCloseRequest(),
    });
    let text = existing.text || "";
    let feeling = existing.feeling || "";
    let weather = existing.weather || "";
    let temp = existing.temp || "";
    let sleepStart = existing.sleepStart || "";
    let sleepEnd = existing.sleepEnd || "";
    const initial = {
      text: existing.text || "",
      weather: weather,
      temp: temp,
      feeling: feeling,
      sleepStart: sleepStart,
      sleepEnd: sleepEnd,
    };

    function feelingsHTML() {
      return XY.model.DIARY_FEELINGS.map((name) => `<button type="button" class="diary-feel-btn ${feeling === name ? "is-active" : ""}" data-diary-feel="${E(name)}">${E(name)}</button>`).join("");
    }

    root.querySelector(".modal").innerHTML = `<div class="modal-head">
        <div>
          <div class="modal-eyebrow">DIARY · 日记</div>
          <h2 class="modal-title">${U.cnDate(U.parseYMD(date))} ${U.cnWeekday(U.parseYMD(date))}</h2>
          <p class="modal-sub">凌晨 1:00–6:00 的日记会显示在时间轴上，内容多可以在板块里上下滚动。</p>
        </div>
        <button class="modal-close" data-modal-close aria-label="关闭">${icon("close")}</button>
      </div>
      <div class="modal-body">
        <div class="diary-meta-row">
          <label class="field-label" for="diaryWeather">天气</label>
          <input class="input" id="diaryWeather" value="${E(weather)}" placeholder="晴 / 多云 / 雨" maxlength="30">
          <label class="field-label" for="diaryTemp">温度</label>
          <input class="input" id="diaryTemp" value="${E(temp)}" placeholder="18°C" maxlength="20">
          <button class="btn" data-diary-weather>${icon("spark")}获取天气</button>
        </div>
        <p class="field-hint" id="diaryWeatherHint">打开后会自动尝试获取当天天气；定位不可用时会按北京获取，可以手动改。</p>
        <div class="field diary-sleep-field">
          <span class="field-label">今日睡眠时间段</span>
          <div class="diary-sleep-row">
            <label class="diary-sleep-label" for="diarySleepStart">入睡</label>
            <input class="input diary-sleep-input" type="time" id="diarySleepStart" value="${E(sleepStart)}">
            <span class="diary-sleep-arrow">→</span>
            <label class="diary-sleep-label" for="diarySleepEnd">起床</label>
            <input class="input diary-sleep-input" type="time" id="diarySleepEnd" value="${E(sleepEnd)}">
            <span class="field-hint">跨夜会分别标在前一天晚上和当天凌晨</span>
          </div>
        </div>
        <div class="field">
          <span class="field-label">今天的整体感受</span>
          <div class="diary-feelings" id="diaryFeelings">${feelingsHTML()}</div>
        </div>
        <div class="field">
          <label class="field-label" for="diaryText">日记正文</label>
          <textarea class="textarea diary-editor" id="diaryText" maxlength="8000" placeholder="今天发生了什么？此刻最想留下的一句话是什么？">${E(existing.text || "")}</textarea>
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn btn-danger" data-diary-delete>${icon("trash")}删除这天</button>
        <span class="spacer"></span>
        <button class="btn btn-quiet" data-modal-close>取消</button>
        <button class="btn btn-primary" data-diary-save>保存日记</button>
      </div>`;
    root.classList.add("is-open");
    setTimeout(() => {
      const ta = root.querySelector("#diaryText");
      if (ta) ta.focus();
    }, 100);

    function fillInputs() {
      const w = root.querySelector("#diaryWeather");
      const t = root.querySelector("#diaryTemp");
      if (w) w.value = weather;
      if (t) t.value = temp;
    }

    async function autoWeather() {
      const hint = root.querySelector("#diaryWeatherHint");
      if (hint) hint.textContent = "正在获取当天天气…";
      try {
        const result = await fetchWeather(date);
        weather = result.weather || weather;
        temp = result.temp || temp;
        fillInputs();
        XY.store.upsertDiary(date, { weather, temp });
        initial.weather = weather;
        initial.temp = temp;
        if (hint) hint.textContent = result.fallback
          ? "已按北京获取；如果不在北京，可以手动改天气和温度。"
          : "已自动填入当天天气和温度，可以手动改。";
      } catch (err) {
        if (hint) hint.textContent = "天气获取失败，可以手动填写。";
      }
    }

    function currentValues() {
      return {
        text: root.querySelector("#diaryText") ? root.querySelector("#diaryText").value || "" : "",
        weather: (root.querySelector("#diaryWeather").value || "").trim(),
        temp: (root.querySelector("#diaryTemp").value || "").trim(),
        feeling: feeling,
        sleepStart: (root.querySelector("#diarySleepStart").value || "").trim(),
        sleepEnd: (root.querySelector("#diarySleepEnd").value || "").trim(),
      };
    }

    function isDirty() {
      const cur = currentValues();
      return cur.text !== initial.text ||
        cur.weather !== initial.weather ||
        cur.temp !== initial.temp ||
        cur.feeling !== initial.feeling ||
        cur.sleepStart !== initial.sleepStart ||
        cur.sleepEnd !== initial.sleepEnd;
    }

    function saveDiary() {
      const values = currentValues();
      text = values.text;
      weather = values.weather;
      temp = values.temp;
      sleepStart = values.sleepStart;
      sleepEnd = values.sleepEnd;
      if ((sleepStart && !sleepEnd) || (!sleepStart && sleepEnd)) {
        toast("睡眠时间请同时填写入睡和起床，或都留空");
        return false;
      }
      if (sleepStart && sleepStart === sleepEnd) {
        toast("入睡和起床时间不能相同");
        return false;
      }
      XY.store.upsertDiary(date, {
        text: values.text,
        weather: values.weather,
        temp: values.temp,
        feeling: values.feeling,
        sleepStart: values.sleepStart,
        sleepEnd: values.sleepEnd,
      });
      if (window.APP) APP.refresh();
      toast("日记已保存");
      return true;
    }

    async function handleCloseRequest() {
      if (!isDirty()) return true;
      const action = await askSaveChanges({
        message: "这天的日记有未保存的修改，要保存后再关闭吗？",
      });
      if (action === "save") {
        if (saveDiary()) { close(); return false; }
        return false;
      }
      return action === "discard";
    }

    root.addEventListener("click", async (e) => {
      const feel = e.target.closest("[data-diary-feel]");
      if (feel) {
        const name = feel.getAttribute("data-diary-feel");
        feeling = feeling === name ? "" : name;
        const box = root.querySelector("#diaryFeelings");
        if (box) box.innerHTML = feelingsHTML();
        return;
      }
      if (e.target.closest("[data-diary-weather]")) {
        const btn = e.target.closest("[data-diary-weather]");
        btn.disabled = true;
        weather = (root.querySelector("#diaryWeather").value || "").trim();
        temp = (root.querySelector("#diaryTemp").value || "").trim();
        await autoWeather();
        btn.disabled = false;
        return;
      }
      if (e.target.closest("[data-diary-save]")) {
        if (saveDiary()) close();
        return;
      }
      if (e.target.closest("[data-diary-delete]")) {
        const ok = await confirmDialog({
          title: "删除这天的日记？",
          message: "天气、温度和正文都会删除；任务不会受影响。",
          confirmText: "删除日记",
          danger: true,
        });
        if (!ok) return;
        XY.store.deleteDiary(date);
        if (window.APP) APP.refresh();
        close();
        toast("日记已删除");
      }
    });

    root.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { e.preventDefault(); requestClose(); return; }
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        root.querySelector("[data-diary-save]").click();
      }
    });

    if (!existing.weather && !existing.temp) setTimeout(autoWeather, 350);
  }

  /* ------------------------------------------------------------------ *
   * 单击任务：贴着任务弹出快速修改
   * ------------------------------------------------------------------ */

  let quickLayer = null;
  let quickCleanup = null;
  let quickDirtyCheck = null;
  let quickSaveHandler = null;
  let quickClosing = false;

  function hideQuickTaskForDrag() {
    if (quickLayer) quickLayer.classList.add("is-drag-hidden");
  }

  function closeQuickTask(opts) {
    opts = opts || {};
    if (!opts.force && quickDirtyCheck && quickDirtyCheck()) {
      if (quickClosing) return;
      quickClosing = true;
      askSaveChanges({ message: "这次快速修改还没保存，要保存后再关闭吗？" }).then((action) => {
        quickClosing = false;
        if (action === "cancel") return;
        if (action === "save") {
          const ok = quickSaveHandler ? quickSaveHandler() : false;
          if (!ok) return;
        }
        closeQuickTask({ force: true });
      });
      return;
    }
    if (quickCleanup) { quickCleanup(); quickCleanup = null; }
    if (quickLayer && quickLayer.parentNode) quickLayer.remove();
    quickLayer = null;
    quickDirtyCheck = null;
    quickSaveHandler = null;
    quickClosing = false;
  }

  function openQuickTask(opts) {
    opts = opts || {};
    if (quickClosing) return;
    const task = XY.store.taskById(opts.taskId);
    if (!task) return;
    closeQuickTask({ force: true });
    let dirty = false;
    const date = opts.date || task.date;
    const isLong = task.mode === "long";
    const exception = isLong && task.exceptions ? task.exceptions[date] : null;
    let start = exception && exception.start ? exception.start : task.start;
    let end = exception && exception.end ? exception.end : task.end;
    const titleValue = exception && exception.title !== undefined ? exception.title : task.title;
    const locationValue = exception && exception.location !== undefined ? exception.location : task.location;
    const notesValue = exception && exception.notes !== undefined ? exception.notes : task.notes;
    let feeling = exception && exception.feeling !== undefined ? exception.feeling : (task.feeling || "");
    let satisfaction = exception && exception.satisfaction !== undefined ? exception.satisfaction : (task.satisfaction || "");
    let subtasks = JSON.parse(JSON.stringify(
      exception && Array.isArray(exception.subtasks) ? exception.subtasks : (task.subtasks || [])
    ));
    const endDateObj = U.parseYMD(date);
    let showFeeling = false;
    if (endDateObj) {
      const endAt = new Date(endDateObj.getFullYear(), endDateObj.getMonth(), endDateObj.getDate(), Math.floor(U.hmToMin(end) / 60), U.hmToMin(end) % 60);
      showFeeling = endAt.getTime() <= Date.now() || XY.model.isDone(task, date);
    }
    let isDone = XY.model.isDone(task, date);
    let layer = document.createElement("div");
    layer.className = "quick-edit";
    layer.setAttribute("role", "dialog");
    layer.setAttribute("tabindex", "-1");
    layer.setAttribute("aria-label", "快速修改任务");
    layer.innerHTML = `<div class="quick-head">
        <div>
          <div class="quick-eyebrow">QUICK EDIT · 快速修改</div>
          <div class="quick-day">${U.cnDate(U.parseYMD(date))} ${U.cnWeekday(U.parseYMD(date))}${isLong ? " · 长期任务" : " · 单次任务"}</div>
        </div>
        <button class="quick-close" data-quick-close aria-label="关闭">${icon("close")}</button>
      </div>
      <div class="quick-body">
        <input id="quickTitle" class="quick-title" value="${E(titleValue)}" maxlength="80" autocomplete="off" aria-label="任务名称">
        <div class="quick-done-row">
          <button type="button" class="quick-done ${isDone ? "is-done" : ""}" data-quick-done>${isDone ? "✓ 已完成" : "标记完成"}</button>
        </div>
        <div class="quick-row">
          <label for="quickStart">开始</label>
          <input type="time" id="quickStart" step="300" value="${E(start)}">
          <label for="quickEnd">结束</label>
          <input type="time" id="quickEnd" step="300" value="${E(end)}">
        </div>
        <input id="quickLocation" class="quick-input" value="${E(locationValue)}" placeholder="地点（可选）" maxlength="80" aria-label="地点">
        <textarea id="quickNotes" class="quick-notes" placeholder="备注（可选）" maxlength="2000" aria-label="备注">${E(notesValue)}</textarea>
        <div class="quick-subs-head"><span>子任务</span><small>拖左侧标识到日历可移出</small><button type="button" data-quick-add-sub>＋ 添加</button></div>
        <div class="quick-subs" id="quickSubs"></div>
        <div class="quick-sub-add">
          <input id="quickSubInput" class="quick-input" placeholder="添加子任务" maxlength="120" autocomplete="off">
          <button type="button" data-quick-add-sub>添加</button>
        </div>
        ${showFeeling ? `<div class="quick-feel">
          <div class="quick-feel-head"><span>任务感受</span><small>时间到了，记一句</small></div>
          <textarea id="quickFeeling" class="quick-notes" maxlength="1200" placeholder="刚刚的任务感觉怎么样？">${E(feeling)}</textarea>
          <div class="quick-sats" id="quickSats">
            ${XY.model.TASK_FEELINGS.map((name) => `<button type="button" class="quick-sat ${satisfaction === name ? "is-active" : ""}" data-quick-sat="${E(name)}">${E(name)}</button>`).join("")}
          </div>
        </div>` : ""}
        ${isLong ? `<div class="quick-scope">这里的修改只影响 <b>${U.cnDate(U.parseYMD(date))}</b> 这一次；双击任务可以编辑整个长期系列。</div>` : ""}
      </div>
      <div class="quick-foot">
        <button type="button" class="quick-delete" data-quick-delete>${isLong ? "删除这一次" : "删除"}</button>
        ${isLong && exception ? `<button type="button" class="quick-delete-series" data-quick-reset>恢复系列设置</button>` : ""}
        ${isLong ? `<button type="button" class="quick-delete-series" data-quick-delete-series>删除整个系列</button>` : ""}
        <button type="button" class="quick-detail" data-quick-detail>详细编辑</button>
        <span class="quick-foot-spacer"></span>
        <button type="button" class="quick-cancel" data-quick-close>取消</button>
        <button type="button" class="quick-save" data-quick-save>保存</button>
      </div>
      <div class="quick-hint">Enter 保存 · Shift + Enter 换行 · Esc 关闭</div>`;
    document.body.appendChild(layer);
    quickLayer = layer;
    layer.addEventListener("input", () => { dirty = true; });
    layer.addEventListener("change", () => { dirty = true; });
    quickDirtyCheck = () => dirty;
    quickSaveHandler = save;

    function renderSubs() {
      const box = layer.querySelector("#quickSubs");
      if (!subtasks.length) {
        box.innerHTML = `<div class="quick-empty">还没有子任务。</div>`;
        return;
      }
      box.innerHTML = subtasks.map((s) => `<div class="quick-sub ${s.done ? "is-done" : ""}" data-sub-id="${E(s.id)}">
        <span class="quick-sub-grip" data-quick-drag-sub="${E(s.id)}" title="拖出：成为独立任务或另一个任务的子任务" aria-label="拖出子任务">${icon("grip")}</span>
        <button type="button" class="quick-sub-check" data-quick-toggle-sub="${E(s.id)}" aria-label="${s.done ? "标记未完成" : "标记完成"}">${s.done ? icon("check") : ""}</button>
        <input value="${E(s.text)}" data-quick-sub-text="${E(s.id)}" maxlength="120" aria-label="子任务内容">
        <button type="button" class="quick-sub-out" data-quick-detach-sub="${E(s.id)}" title="直接移出为独立任务" aria-label="移出为独立任务">↗</button>
        <button type="button" class="quick-sub-del" data-quick-del-sub="${E(s.id)}" aria-label="删除子任务">${icon("close")}</button>
      </div>`).join("");
    }

    function syncSubTexts() {
      layer.querySelectorAll("[data-quick-sub-text]").forEach((input) => {
        const sub = subtasks.find((s) => s.id === input.getAttribute("data-quick-sub-text"));
        if (sub) sub.text = input.value;
      });
    }

    function addSub() {
      const input = layer.querySelector("#quickSubInput");
      const text = (input.value || "").trim();
      if (!text) { input.focus(); return; }
      dirty = true;
      subtasks.push({ id: U.uid("s"), text, done: false });
      input.value = "";
      renderSubs();
      input.focus();
    }

    function position() {
      const rect = opts.anchorEl && opts.anchorEl.getBoundingClientRect ? opts.anchorEl.getBoundingClientRect() : null;
      const width = layer.offsetWidth || 340;
      const height = layer.offsetHeight || 360;
      let left;
      let top;
      if (rect) {
        if (rect.right + width + 12 <= window.innerWidth) left = rect.right + 10;
        else if (rect.left - width - 10 >= 6) left = rect.left - width - 10;
        else left = U.clamp(rect.left, 8, window.innerWidth - width - 8);
        top = U.clamp(rect.top - 8, 74, Math.max(74, window.innerHeight - height - 10));
      } else {
        left = window.innerWidth - width - 18;
        top = 90;
      }
      layer.style.left = left.toFixed(0) + "px";
      layer.style.top = top.toFixed(0) + "px";
    }

    function readValues() {
      const title = (layer.querySelector("#quickTitle").value || "").trim();
      if (!title) { toast("任务名称不能为空"); layer.querySelector("#quickTitle").focus(); return null; }
      const startVal = layer.querySelector("#quickStart").value || start;
      const endVal = layer.querySelector("#quickEnd").value || end;
      if (U.hmToMin(endVal) <= U.hmToMin(startVal)) { toast("结束时间需要晚于开始时间"); return null; }
      syncSubTexts();
      const feelEl = layer.querySelector("#quickFeeling");
      return {
        title,
        start: startVal,
        end: endVal,
        location: (layer.querySelector("#quickLocation").value || "").trim(),
        notes: (layer.querySelector("#quickNotes").value || "").trim(),
        subtasks: subtasks.map((s) => {
          const out = { id: s.id, text: (s.text || "").trim(), done: !!s.done };
          if (s.origin) out.origin = s.origin;
          return out;
        }).filter((s) => s.text),
        feeling: feelEl ? (feelEl.value || "").trim() : feeling,
        satisfaction,
      };
    }

    function save() {
      const values = readValues();
      if (!values) return false;
      const fresh = XY.store.taskById(task.id);
      if (!fresh) { closeQuickTask({ force: true }); return false; }
      if (isLong) {
        fresh.exceptions = fresh.exceptions || {};
        const prev = fresh.exceptions[date];
        const baseSubs = JSON.stringify(fresh.subtasks || []);
        const nextSubs = JSON.stringify(values.subtasks);
        const changed = prev || values.title !== fresh.title || values.location !== fresh.location ||
          values.notes !== fresh.notes || nextSubs !== baseSubs || values.start !== fresh.start ||
          values.end !== fresh.end || values.feeling !== fresh.feeling || values.satisfaction !== fresh.satisfaction;
        if (changed) {
          fresh.exceptions[date] = Object.assign({}, prev || {}, {
            title: values.title,
            location: values.location,
            notes: values.notes,
            subtasks: values.subtasks,
            start: values.start,
            end: values.end,
            feeling: values.feeling,
            satisfaction: values.satisfaction,
            deleted: false,
          });
        }
      } else {
        fresh.title = values.title;
        fresh.location = values.location;
        fresh.notes = values.notes;
        fresh.subtasks = values.subtasks;
        fresh.start = values.start;
        fresh.end = values.end;
        fresh.feeling = values.feeling;
        fresh.satisfaction = values.satisfaction;
      }
      fresh.updatedAt = new Date().toISOString();
      XY.store.upsertTask(fresh);
      closeQuickTask({ force: true });
      APP.refresh();
      toast("修改已保存");
      return true;
    }

    function remove() {
      const fresh = XY.store.taskById(task.id);
      if (!fresh) return;
      if (isLong) {
        const prev = fresh.exceptions && fresh.exceptions[date];
        fresh.exceptions = fresh.exceptions || {};
        fresh.exceptions[date] = Object.assign({}, prev || {}, { deleted: true });
        XY.store.save();
        closeQuickTask({ force: true });
        APP.refresh();
        toast(`已删除 ${U.cnDate(U.parseYMD(date))} 这一次`, {
          action: {
            label: "撤销",
            onClick: () => {
              const t = XY.store.taskById(task.id);
              if (!t) return;
              if (prev) t.exceptions[date] = prev;
              else delete t.exceptions[date];
              XY.store.save();
              APP.refresh();
            },
          },
        });
      } else {
        const snapshot = JSON.parse(JSON.stringify(fresh));
        XY.store.deleteTask(fresh.id);
        closeQuickTask({ force: true });
        APP.refresh();
        toast("任务已删除", {
          action: {
            label: "撤销",
            onClick: () => {
              XY.store.upsertTask(snapshot);
              APP.refresh();
            },
          },
        });
      }
    }

    function resetOccurrence() {
      const fresh = XY.store.taskById(task.id);
      if (!fresh) return;
      if (fresh.exceptions) delete fresh.exceptions[date];
      XY.store.save();
      closeQuickTask({ force: true });
      APP.refresh();
      toast("已恢复为系列设置");
    }

    async function removeSeries() {
      const ok = await confirmDialog({
        title: "删除整个长期任务？",
        message: `“<b>${E(task.title)}</b>”的所有周次都会被删除，包括已经单独调整过的这一次。`,
        confirmText: "删除整个系列",
        danger: true,
      });
      if (!ok) return;
      XY.store.deleteTask(task.id);
      closeQuickTask({ force: true });
      APP.refresh();
      toast("长期任务已删除");
    }

    layer.addEventListener("pointerdown", (e) => {
      const grip = e.target.closest("[data-quick-drag-sub]");
      if (!grip) return;
      e.preventDefault();
      e.stopPropagation();
      syncSubTexts();
      const subId = grip.getAttribute("data-quick-drag-sub");
      const parentId = task.id;
      const day = date;
      const x = e.clientX;
      const y = e.clientY;
      if (window.APP && APP.beginSubtaskDrag) APP.beginSubtaskDrag(parentId, day, subId, x, y);
    }, true);

    layer.addEventListener("click", (e) => {
      if (e.target.closest("[data-quick-close]")) { closeQuickTask(); return; }
      if (e.target.closest("[data-quick-save]")) { save(); return; }
      if (e.target.closest("[data-quick-done]")) {
        XY.store.toggleDone(task.id, date);
        isDone = XY.model.isDone(task, date);
        const doneBtn = layer.querySelector("[data-quick-done]");
        if (doneBtn) {
          doneBtn.classList.toggle("is-done", isDone);
          doneBtn.textContent = isDone ? "✓ 已完成" : "标记完成";
        }
        if (window.APP) APP.refresh();
        return;
      }
      if (e.target.closest("[data-quick-detail]")) {
        if (dirty) {
          if (!save()) return;
        } else {
          closeQuickTask({ force: true });
        }
        XY.editor.open({ taskId: task.id });
        return;
      }
      if (e.target.closest("[data-quick-delete]")) { remove(); return; }
      if (e.target.closest("[data-quick-reset]")) { resetOccurrence(); return; }
      if (e.target.closest("[data-quick-delete-series]")) { removeSeries(); return; }
      if (e.target.closest("[data-quick-add-sub]")) { e.preventDefault(); dirty = true; addSub(); return; }
      const sat = e.target.closest("[data-quick-sat]");
      if (sat) {
        const name = sat.getAttribute("data-quick-sat");
        satisfaction = satisfaction === name ? "" : name;
        dirty = true;
        layer.querySelectorAll("[data-quick-sat]").forEach((btn) => {
          btn.classList.toggle("is-active", btn.getAttribute("data-quick-sat") === satisfaction);
        });
        return;
      }
      const toggle = e.target.closest("[data-quick-toggle-sub]");
      if (toggle) {
        const sub = subtasks.find((s) => s.id === toggle.getAttribute("data-quick-toggle-sub"));
        if (sub) { syncSubTexts(); dirty = true; sub.done = !sub.done; renderSubs(); }
        return;
      }
      const out = e.target.closest("[data-quick-detach-sub]");
      if (out) {
        e.preventDefault();
        syncSubTexts();
        const subId = out.getAttribute("data-quick-detach-sub");
        closeQuickTask({ force: true });
        if (window.APP && APP.detachSubtask) APP.detachSubtask(task.id, date, subId, { keepSchedule: true });
        return;
      }
      const del = e.target.closest("[data-quick-del-sub]");
      if (del) {
        syncSubTexts();
        dirty = true;
        subtasks = subtasks.filter((s) => s.id !== del.getAttribute("data-quick-del-sub"));
        renderSubs();
      }
    });

    layer.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { e.preventDefault(); closeQuickTask(); return; }
      if (e.key === "Enter" && !e.shiftKey) {
        if (e.target.tagName === "BUTTON") return;
        if (e.target.id === "quickSubInput" && (e.target.value || "").trim()) {
          e.preventDefault();
          addSub();
          return;
        }
        e.preventDefault();
        save();
      }
    });

    const outside = (e) => {
      if (!layer.isConnected) return;
      if (layer.contains(e.target)) return;
      if (opts.anchorEl && opts.anchorEl.contains(e.target)) return;
      closeQuickTask();
    };
    const onScroll = (e) => {
      // 内部滚动（正文 / 感受 / 子任务）不关闭窗口；页面滚动时重新贴住任务，而不是关掉。
      if (quickLayer && e && e.target && quickLayer.contains(e.target)) return;
      position();
    };
    const onResize = () => position();
    setTimeout(() => { if (layer.isConnected) document.addEventListener("pointerdown", outside); }, 0);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    quickCleanup = () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };

    renderSubs();
    position();
    requestAnimationFrame(position);
    setTimeout(() => {
      // 打开时只聚焦容器，不自动进入标题编辑；用户自己点要改的字段。
      if (layer.isConnected) layer.focus({ preventScroll: true });
    }, 80);
  }

  /* ------------------------------------------------------------------ *
   * 快捷键帮助 / 跳转日期
   * ------------------------------------------------------------------ */

  function openShortcuts() {
    const rows = [
      ["切换日视图", "1 或 D"],
      ["切换三日视图", "2"],
      ["切换周视图", "3 或 W"],
      ["切换月视图", "4 或 M"],
      ["回到今天", "T 或 Home"],
      ["上一段 / 下一段", "← / →"],
      ["新建单次任务", "N"],
      ["新建长期任务", "L"],
      ["打开设置", "S"],
      ["打开课表导入", "I"],
      ["打开纪念日", "A"],
      ["打开今天日记", "J"],
      ["跳转到日期", "G"],
      ["保存快速修改 / 详细编辑", "Enter / Ctrl + Enter"],
      ["备注内换行", "Shift + Enter"],
      ["取消框选 / 关闭弹窗", "Esc"],
      ["时间轴上下翻页", "PageUp / PageDown"],
      ["打开这个帮助", "?"],
    ];
    const { root } = mountModal(`
      <div class="modal-head">
        <div>
          <div class="modal-eyebrow">SHORTCUTS · 快捷键</div>
          <h2 class="modal-title">少点几次鼠标</h2>
          <p class="modal-sub">输入框里打字时不会触发这些快捷键。</p>
        </div>
        <button class="modal-close" data-modal-close aria-label="关闭">${icon("close")}</button>
      </div>
      <div class="modal-body">
        <div class="shortcut-list">
          ${rows.map(([label, keys]) => `<div class="shortcut-row"><span>${E(label)}</span><span>${keys.split(" / ").map((k) => `<kbd class="kbd">${E(k)}</kbd>`).join(" ")}</span></div>`).join("")}
        </div>
      </div>`);
    root.classList.add("is-open");
  }

  function openJumpDate(onPick) {
    const { root, close } = mountModal(`
      <div class="modal-head">
        <div>
          <div class="modal-eyebrow">JUMP · 跳转</div>
          <h2 class="modal-title">跳到哪一天？</h2>
        </div>
        <button class="modal-close" data-modal-close aria-label="关闭">${icon("close")}</button>
      </div>
      <div class="modal-body">
        <div class="field">
          <label class="field-label" for="jumpDate">日期</label>
          <input type="date" id="jumpDate" class="input" value="${U.todayStr()}">
          <p class="field-hint">会保持当前视图（日 / 三日 / 周 / 月），只移动日期。</p>
        </div>
        <div class="anniv-form-actions">
          <button class="btn btn-quiet" data-modal-close>取消</button>
          <button class="btn btn-primary" data-jump-go>跳转</button>
        </div>
      </div>`);
    root.classList.add("is-open");
    const input = root.querySelector("#jumpDate");
    setTimeout(() => input.focus(), 100);
    root.querySelector("[data-jump-go]").addEventListener("click", () => {
      if (!U.parseYMD(input.value)) { toast("请选择一个有效日期"); return; }
      if (onPick) onPick(input.value);
      close();
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        if (U.parseYMD(input.value)) { if (onPick) onPick(input.value); close(); }
      }
    });
  }

  /* ------------------------------------------------------------------ *
   * 任务类型管理（新建 / 改名 / 换色 / 删除）
   * ------------------------------------------------------------------ */

  function openTypeManager(onChange) {
    const state = XY.store.state;
    const { root, close } = mountModal("", "is-wide");
    let scrollTop = 0;

    function rerender() {
      const body = root.querySelector(".modal-body");
      if (body) scrollTop = body.scrollTop;
      const rows = state.types.map((t) => {
        const count = state.tasks.filter((x) => x.typeId === t.id).length;
        return `<div class="type-row">
          <input type="color" class="color-input" value="${t.color}" data-type-color="${E(t.id)}" aria-label="${E(t.name)}颜色">
          <input class="input" value="${E(t.name)}" data-type-name="${E(t.id)}" maxlength="10" aria-label="类型名称">
          <span class="count">${count}</span>
          <button class="btn btn-danger" data-type-delete="${E(t.id)}" ${state.types.length <= 1 ? "disabled" : ""} aria-label="删除类型">${icon("trash")}</button>
        </div>`;
      }).join("");
      root.querySelector(".modal").innerHTML = `<div class="modal-head">
        <div>
          <div class="modal-eyebrow">TYPES · 任务类型</div>
          <h2 class="modal-title">给任务配一套颜色</h2>
          <p class="modal-sub">类型的颜色会直接成为任务块颜色。可以随时改名、换色或删除；删除类型时，任务会移到“成长”。</p>
        </div>
        <button class="modal-close" data-modal-close aria-label="关闭">${icon("close")}</button>
      </div>
      <div class="modal-body">
        <section class="settings-section">
          <h3 class="section-title">${icon("spark")}所有类型</h3>
          <div class="type-list">${rows}</div>
          <button class="btn" data-type-reclassify style="align-self:flex-start">${icon("spark")}按标题重新识别全部任务</button>
          <div class="type-add">
            <input type="color" class="color-input" id="typeNewColor" value="${U.TYPE_PALETTE[state.types.length % U.TYPE_PALETTE.length]}" aria-label="新类型颜色">
            <input class="input grow" id="typeNewName" placeholder="新类型名称，如：课程、实验、社团" maxlength="10">
            <button class="btn" data-type-add>添加类型</button>
          </div>
        </section>
      </div>`;
      const bodyNext = root.querySelector(".modal-body");
      if (bodyNext) bodyNext.scrollTop = scrollTop;
    }

    root.addEventListener("change", (e) => {
      const color = e.target.getAttribute("data-type-color");
      if (color) {
        XY.store.updateType(color, { color: e.target.value });
        if (window.APP) APP.refresh();
        if (onChange) onChange();
        return;
      }
      const name = e.target.getAttribute("data-type-name");
      if (name) {
        XY.store.updateType(name, { name: e.target.value });
        if (window.APP) APP.refresh();
        if (onChange) onChange();
      }
    });

    root.addEventListener("click", async (e) => {
      if (e.target.closest("[data-type-add]")) {
        const nameInput = root.querySelector("#typeNewName");
        const colorInput = root.querySelector("#typeNewColor");
        const name = (nameInput.value || "").trim();
        if (!name) { nameInput.focus(); toast("先给新类型起个名字"); return; }
        const id = XY.store.addType(name, colorInput.value);
        if (window.APP) APP.refresh();
        if (onChange) onChange(id);
        rerender();
        const next = root.querySelector("#typeNewName");
        if (next) next.focus();
        toast("已添加类型「" + name + "」");
        return;
      }
      if (e.target.closest("[data-type-reclassify]")) {
        const ok = await confirmDialog({
          title: "按标题重新识别所有任务？",
          message: "会根据标题、地点、备注里的关键词重新归类；手动改过的类型也会被覆盖。",
          confirmText: "开始识别",
        });
        if (!ok) return;
        const changed = reclassifyAllTasks();
        if (window.APP) APP.refresh();
        if (onChange) onChange();
        rerender();
        toast(`重新识别完成：${changed} 条任务换了类型`);
        return;
      }
      const del = e.target.closest("[data-type-delete]");
      if (del) {
        const id = del.getAttribute("data-type-delete");
        const type = XY.store.typeById(id);
        const count = state.tasks.filter((t) => t.typeId === id).length;
        const fallback = state.types.find((t) => t.id === "growth" && t.id !== id) || state.types.find((t) => t.id !== id);
        const ok = await confirmDialog({
          title: "删除这个类型？",
          message: `「<b>${E(type.name)}</b>」下有 ${count} 个任务，删除后这些任务会移到「${E(fallback ? fallback.name : "成长")}」。`,
          confirmText: "删除类型",
          danger: true,
        });
        if (!ok) return;
        XY.store.deleteType(id);
        if (window.APP) APP.refresh();
        if (onChange) onChange();
        rerender();
        toast("类型已删除");
      }
    });

    rerender();
    root.classList.add("is-open");
    setTimeout(() => {
      const input = root.querySelector("#typeNewName");
      if (input) input.focus();
    }, 120);
  }

  /* ------------------------------------------------------------------ *
   * 纪念日 / 生日
   * ------------------------------------------------------------------ */

  const ANNIV_KINDS = {
    birthday: { label: "生日", icon: "cake" },
    anniversary: { label: "纪念日", icon: "gift" },
    festival: { label: "节日", icon: "spark" },
    other: { label: "其他", icon: "gift" },
  };

  function annivDateLabel(item, next) {
    const base = U.parseYMD(item.date);
    if (!base) return "";
    if (item.repeat === "once") return `${base.getFullYear()}年${base.getMonth() + 1}月${base.getDate()}日`;
    const nextText = next ? `${next.getMonth() + 1}月${next.getDate()}日` : "—";
    return `每年 ${base.getMonth() + 1}月${base.getDate()}日 · 下次 ${nextText}`;
  }

  function annivCountdown(next) {
    if (!next) return "已过";
    const days = U.diffDays(U.today(), next);
    if (days === 0) return "就是今天";
    if (days === 1) return "明天";
    return `${days} 天后`;
  }

  function openAnniversaries(initialId) {
    const state = XY.store.state;
    let editingId = initialId || null;
    const { root, close } = mountModal("", "is-wide");

    function sortItems() {
      return state.anniversaries
        .map((item) => ({ item, next: M.nextAnniversaryDate(item, new Date()) }))
        .sort((a, b) => {
          if (a.next && b.next) return a.next - b.next;
          if (a.next) return -1;
          if (b.next) return 1;
          return a.item.title.localeCompare(b.item.title, "zh");
        });
    }

    function formHTML() {
      const editing = editingId ? state.anniversaries.find((a) => a.id === editingId) : null;
      const item = editing || { title: "", date: U.todayStr(), repeat: "yearly", kind: "birthday", notes: "" };
      return `<div class="anniv-form">
        <div class="field-row">
          <div class="field">
            <label class="field-label" for="annivTitle">名称</label>
            <input id="annivTitle" class="input" value="${E(item.title)}" placeholder="例如：妈妈生日、在一起纪念日" maxlength="40">
          </div>
          <div class="field">
            <label class="field-label" for="annivDate">日期</label>
            <input id="annivDate" type="date" class="input" value="${E(item.date)}">
          </div>
        </div>
        <div class="field-row">
          <div class="field">
            <label class="field-label" for="annivKind">类型</label>
            <select id="annivKind" class="select">
              ${Object.entries(ANNIV_KINDS).map(([key, kind]) => `<option value="${key}" ${item.kind === key ? "selected" : ""}>${kind.label}</option>`).join("")}
            </select>
          </div>
          <div class="field">
            <span class="field-label">提醒方式</span>
            <label class="check-line" style="padding-top:9px">
              <input type="checkbox" id="annivYearly" ${item.repeat === "yearly" ? "checked" : ""}> 每年重复（适合生日、纪念日）
            </label>
          </div>
        </div>
        <div class="field">
          <label class="field-label" for="annivNotes">备注 <span class="optional">可选</span></label>
          <input id="annivNotes" class="input" value="${E(item.notes)}" placeholder="礼物想法、和谁一起过…" maxlength="200">
        </div>
        <div class="anniv-form-actions">
          ${editing ? `<button class="btn btn-quiet" data-anniv-reset>取消修改</button>` : ""}
          <button class="btn btn-primary" data-anniv-save>${editing ? "保存修改" : "添加纪念日"}</button>
        </div>
      </div>`;
    }

    function listHTML() {
      const items = sortItems();
      if (!items.length) {
        return `<div class="anniv-empty">还没有纪念日。<br>生日、在一起的日子、重要的人，都可以记在这里。</div>`;
      }
      return items.map(({ item, next }) => {
        const kind = ANNIV_KINDS[item.kind] || ANNIV_KINDS.other;
        return `<div class="anniv-item kind-${item.kind}">
          <span class="anniv-item-icon">${icon(kind.icon)}</span>
          <span class="anniv-item-main">
            <b>${E(item.title)}</b>
            <small>${E(annivDateLabel(item, next))}${item.notes ? " · " + E(item.notes) : ""}</small>
          </span>
          <span class="anniv-pill">${E(annivCountdown(next))}</span>
          <button class="anniv-edit" data-anniv-edit="${E(item.id)}" title="编辑">编辑</button>
          <button class="anniv-del" data-anniv-delete="${E(item.id)}" title="删除">${icon("trash")}</button>
        </div>`;
      }).join("");
    }

    function render(keepScroll) {
      const body = root.querySelector(".modal-body");
      const scroll = keepScroll && body ? body.scrollTop : 0;
      root.querySelector(".modal").innerHTML = `<div class="modal-head">
        <div>
          <div class="modal-eyebrow">MEMORIAL · 纪念日</div>
          <h2 class="modal-title">把重要的日子留下来</h2>
          <p class="modal-sub">生日、纪念日、节日都可以放在这里；每年重复的日子会自动出现在日历上。</p>
        </div>
        <button class="modal-close" data-modal-close aria-label="关闭">${icon("close")}</button>
      </div>
      <div class="modal-body">
        <section class="settings-section">
          <h3 class="section-title">${icon(editingId ? "note" : "plus")}${editingId ? "编辑纪念日" : "添加纪念日"}</h3>
          ${formHTML()}
        </section>
        <section class="settings-section">
          <h3 class="section-title">${icon("gift")}全部纪念日 <span class="anniv-total">${state.anniversaries.length}</span></h3>
          <div class="anniv-list">${listHTML()}</div>
        </section>
      </div>`;
      if (keepScroll) {
        const nextBody = root.querySelector(".modal-body");
        if (nextBody) nextBody.scrollTop = scroll;
      }
    }

    root.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        save();
      }
    });

    function save() {
      const title = (root.querySelector("#annivTitle").value || "").trim();
      const date = root.querySelector("#annivDate").value;
      if (!title) { toast("先给这个日子起个名字"); root.querySelector("#annivTitle").focus(); return; }
      if (!U.parseYMD(date)) { toast("请选择正确的日期"); return; }
      const payload = {
        title,
        date,
        kind: root.querySelector("#annivKind").value,
        repeat: root.querySelector("#annivYearly").checked ? "yearly" : "once",
        notes: (root.querySelector("#annivNotes").value || "").trim(),
      };
      if (editingId) {
        XY.store.updateAnniversary(editingId, payload);
        toast("纪念日已更新");
        editingId = null;
      } else {
        XY.store.addAnniversary(payload);
        toast("纪念日已添加");
        editingId = null;
      }
      if (window.APP) APP.refresh();
      render(true);
    }

    root.addEventListener("click", async (e) => {
      if (e.target.closest("[data-anniv-save]")) { e.preventDefault(); save(); return; }
      if (e.target.closest("[data-anniv-reset]")) {
        e.preventDefault();
        editingId = null;
        render(true);
        return;
      }
      const editBtn = e.target.closest("[data-anniv-edit]");
      if (editBtn) {
        editingId = editBtn.getAttribute("data-anniv-edit");
        render(true);
        const title = root.querySelector("#annivTitle");
        if (title) { title.focus(); title.select(); }
        return;
      }
      const delBtn = e.target.closest("[data-anniv-delete]");
      if (delBtn) {
        const id = delBtn.getAttribute("data-anniv-delete");
        const item = state.anniversaries.find((a) => a.id === id);
        if (!item) return;
        const ok = await confirmDialog({
          title: "删除这个纪念日？",
          message: `“<b>${E(item.title)}</b>”会从日历上移除。`,
          confirmText: "删除",
          danger: true,
        });
        if (!ok) return;
        XY.store.deleteAnniversary(id);
        if (editingId === id) editingId = null;
        if (window.APP) APP.refresh();
        render(true);
        toast("纪念日已删除");
      }
    });

    render(false);
    root.classList.add("is-open");
    setTimeout(() => {
      const title = root.querySelector("#annivTitle");
      if (title) title.focus();
    }, 120);
  }

  /* ------------------------------------------------------------------ *
   * 课表导入
   * ------------------------------------------------------------------ */

  const SAMPLE_TEXT = `高等数学 周一 08:00-09:40 教三楼201 1-16周
大学英语 周三 10:00-11:40 文科楼B203 1-16周
数据结构 周二 14:00-15:40 计算机楼302 1-8周
体育（羽毛球） 周五 16:00-17:30 体育馆 1-16周`;

  function openImport() {
    const state = XY.store.state;
    const { root, close } = mountModal(`
      <div class="modal-head">
        <div>
          <div class="modal-eyebrow">IMPORT · 课表</div>
          <h2 class="modal-title">把课表铺进计划桌</h2>
          <p class="modal-sub">直接粘贴、CSV / TSV，或从 Excel 复制的“时间 × 星期”网格都可以。每门课会变成一条长期任务。</p>
        </div>
        <button class="modal-close" data-modal-close aria-label="关闭">${icon("close")}</button>
      </div>
      <div class="modal-body">
        <div class="import-grid">
          <div class="import-pane">
            <div class="field-row">
              <div class="field">
                <label class="field-label" for="impSemStart">学期第 1 周周一</label>
                <input type="date" class="input" id="impSemStart" value="${E(state.settings.semesterStart)}">
              </div>
              <div class="field">
                <label class="field-label" for="impWeeks">默认周次</label>
                <input class="input" id="impWeeks" value="1-16" placeholder="如 1-16">
              </div>
            </div>
            <div class="field">
              <label class="field-label" for="impType">这些课算作</label>
              <select class="select" id="impType">
                ${state.types.map((t) => `<option value="${E(t.id)}" ${t.id === "course" ? "selected" : ""}>${E(t.name)}</option>`).join("")}
              </select>
            </div>
            <div class="settings-row">
              <label class="check-line"><input type="checkbox" id="impRemoveDemo" checked> 导入前清除示例任务</label>
              <label class="check-line"><input type="checkbox" id="impSkipDup" checked> 跳过重复课程</label>
            </div>
            <div class="field">
              <label class="field-label" for="impText">粘贴课表内容
                <span style="display:flex;align-items:center;gap:4px">
                  <button type="button" class="btn btn-quiet" id="impLoadBtn" style="padding:2px 7px;font-size:10px">读取文件</button>
                  <button type="button" class="btn btn-quiet" id="impSampleBtn" style="padding:2px 7px;font-size:10px">填入示例</button>
                </span>
              </label>
              <textarea class="textarea" id="impText" placeholder="每行一门课，例如：&#10;高等数学 周一 08:00-09:40 教三楼201 1-16周&#10;或者直接粘贴 Excel 里的整张课表。"></textarea>
              <p class="field-hint">支持 .csv / .txt / .json 文件；星期可写“周一 / 星期一”，时间可写 08:00-09:40 或“第1-2节”，周次可写 1-16、单周、双周。</p>
              <input type="file" id="impFile" accept=".csv,.tsv,.txt,.json,text/plain,application/json" hidden>
            </div>
          </div>
          <div class="preview-pane">
            <div class="preview-head"><span>识别结果</span><span id="impCount">0 门课程</span></div>
            <div class="preview-list" id="impPreview"><div class="preview-empty">把课表贴到左边，<br>这里会实时显示识别结果。</div></div>
            <div class="preview-warn" id="impWarn" hidden></div>
          </div>
        </div>
      </div>
      <div class="modal-foot">
        <span class="import-foot-note" id="impMode">等待粘贴…</span>
        <span class="spacer"></span>
        <button class="btn btn-quiet" data-modal-close>取消</button>
        <button class="btn btn-primary" data-act="do-import" id="impDo">导入课程</button>
      </div>`, "is-wide");

    const textarea = root.querySelector("#impText");
    const weeksInput = root.querySelector("#impWeeks");
    const semInput = root.querySelector("#impSemStart");
    const typeSelect = root.querySelector("#impType");
    const preview = root.querySelector("#impPreview");
    const countEl = root.querySelector("#impCount");
    const warnEl = root.querySelector("#impWarn");
    const modeEl = root.querySelector("#impMode");
    const doBtn = root.querySelector("#impDo");
    let courses = [];
    let warnings = [];

    function typeColor() {
      return XY.store.typeColor(typeSelect.value);
    }

    function renderPreview() {
      const color = typeColor();
      countEl.textContent = `${courses.length} 门课程`;
      if (!courses.length) {
        preview.innerHTML = `<div class="preview-empty">${textarea.value.trim() ? "还没识别出课程。<br>检查一下每一行是否都有星期和时间。" : "把课表贴到左边，<br>这里会实时显示识别结果。"}</div>`;
        doBtn.textContent = "导入课程";
        return;
      }
      const rows = courses.slice(0, 40).map((c) => {
        const wdName = `周${U.DOW_CN[c.weekday - 1]}`;
        const weeks = c.weeks.length ? M.weeksText(c.weeks) : "每周";
        return `<div class="preview-row" style="--c:${color}">
          <span class="preview-dot"></span>
          <span class="preview-main"><span class="preview-name">${E(c.title)}</span><span class="preview-when">${wdName} ${U.clock(c.startMin)}–${U.clock(c.endMin)} · ${weeks}${c.sectionLabel ? " · " + c.sectionLabel : ""}</span></span>
          <span class="preview-loc">${E(c.location || "")}</span>
        </div>`;
      }).join("");
      preview.innerHTML = rows + (courses.length > 40 ? `<div class="preview-empty">还有 ${courses.length - 40} 门未显示…</div>` : "");
      doBtn.textContent = `导入 ${courses.length} 门课程`;
      if (warnings.length) {
        warnEl.hidden = false;
        warnEl.textContent = `有 ${warnings.length} 行没认出来：` + warnings.slice(0, 2).join("；");
      } else {
        warnEl.hidden = true;
      }
    }

    function refresh() {
      const result = XY.importer.parse(textarea.value, {
        defaultWeeks: weeksInput.value || "1-16",
        semesterStart: semInput.value,
      });
      courses = result.courses;
      warnings = result.warnings;
      const modeMap = { text: "逐行文本", table: "表格", grid: "课表网格", json: "JSON", empty: "等待粘贴" };
      modeEl.textContent = `识别为：${modeMap[result.mode] || "文本"}${warnings.length ? ` · ${warnings.length} 行未识别` : ""}`;
      renderPreview();
    }

    const debounced = U.debounce(refresh, 220);
    textarea.addEventListener("input", debounced);
    weeksInput.addEventListener("input", debounced);
    semInput.addEventListener("change", () => {
      const d = U.parseYMD(semInput.value);
      if (d) semInput.value = U.ymd(U.startOfWeek(d));
      refresh();
    });
    typeSelect.addEventListener("change", renderPreview);

    const sampleBtn = root.querySelector("#impSampleBtn");
    if (sampleBtn) {
      sampleBtn.addEventListener("click", () => {
        textarea.value = SAMPLE_TEXT;
        refresh();
        textarea.focus();
      });
    }

    const fileInput = root.querySelector("#impFile");
    const loadBtn = root.querySelector("#impLoadBtn");
    if (fileInput && loadBtn) {
      loadBtn.addEventListener("click", () => fileInput.click());
      fileInput.addEventListener("change", async () => {
        const file = fileInput.files && fileInput.files[0];
        fileInput.value = "";
        if (!file) return;
        try {
          let text = await file.text();
          // 有些从 Excel 导出的 CSV 是 GBK 编码，UTF-8 解码失败时再试一次。
          if (text.includes("\uFFFD")) {
            try {
              text = new TextDecoder("gbk").decode(await file.arrayBuffer());
            } catch (err) { /* 保持 UTF-8 结果 */ }
          }
          textarea.value = text;
          refresh();
          textarea.focus();
          toast(`已读取 ${file.name}`);
        } catch (err) {
          toast("文件读取失败：" + (err.message || err));
        }
      });
    }

    root.querySelector("[data-act='do-import']").addEventListener("click", () => {
      if (!courses.length) { toast("还没有识别到课程"); return; }
      const typeId = typeSelect.value;
      let tasks = XY.importer.toTasks(courses, {
        semesterStart: semInput.value,
        typeId,
        defaultWeeks: weeksInput.value || "1-16",
      });
      let skipped = 0;
      if (root.querySelector("#impSkipDup").checked) {
        const keys = new Set(
          state.tasks.filter((t) => t.mode === "long").map((t) => [
            t.title.trim(), t.start, t.end,
            (t.repeat.weekdays || []).join(","),
            (t.repeat.weekNumbers || []).join(","),
          ].join("|"))
        );
        tasks = tasks.filter((t) => {
          const key = [t.title.trim(), t.start, t.end, (t.repeat.weekdays || []).join(","), (t.repeat.weekNumbers || []).join(",")].join("|");
          if (keys.has(key)) { skipped++; return false; }
          keys.add(key);
          return true;
        });
      }
      if (!tasks.length) {
        toast(skipped ? `这 ${skipped} 门课已经在计划桌里了` : "没有可导入的课程");
        return;
      }
      const sem = U.parseYMD(semInput.value);
      if (sem) state.settings.semesterStart = U.ymd(U.startOfWeek(sem));
      state.settings.hiddenTypes = state.settings.hiddenTypes.filter((id) => id !== typeId);
      if (root.querySelector("#impRemoveDemo").checked) XY.store.removeDemo();
      state.tasks.push(...tasks);
      XY.store.save();
      if (window.APP) APP.refresh();
      close();
      toast(`已导入 ${tasks.length} 门课程${skipped ? `，跳过 ${skipped} 条重复` : ""}`);
    });

    setTimeout(() => textarea.focus(), 180);
  }

  XY.dialogs = {
    toast,
    confirm: confirmDialog,
    askSaveChanges,
    lightbox,
    openSettings,
    openImport,
    openAnniversaries,
    openTypeManager,
    openShortcuts,
    openJumpDate,
    openQuickTask,
    closeQuickTask,
    hideQuickTaskForDrag,
    openDiary,
  };
})();
