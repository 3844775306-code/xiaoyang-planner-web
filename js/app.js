/* 小阳计划桌 · 应用入口：状态、导航、快捷键与全局交互 */
(function () {
  "use strict";

  const XY = window.XY;
  const U = XY.util;
  const M = XY.model;
  const E = U.escapeHTML;

  const rail = document.getElementById("rail");
  const topbar = document.getElementById("topbar");
  const viewRoot = document.getElementById("viewRoot");
  const bannerHost = document.getElementById("bannerHost");
  const boot = document.getElementById("boot");

  const VIEWS = [
    { id: "day", label: "日", key: "1" },
    { id: "3day", label: "三日", key: "2" },
    { id: "week", label: "周", key: "3" },
    { id: "month", label: "月", key: "4" },
  ];

  let suppressClick = false;
  let draft = null;
  let suppressDraftClearUntil = 0;

  function applyDisplaySettings() {
    const s = XY.store.state && XY.store.state.settings;
    if (!s) return;
    document.body.dataset.font = s.fontFamily || "default";
    document.body.dataset.eventSize = s.eventFontSize || "normal";
  }

  function bindTimeAxis() {
    const cal = viewRoot.querySelector(".cal");
    if (!cal) return;
    const sync = () => {
      const x = cal.scrollLeft;
      cal.querySelectorAll(".time-col, .cal-head-gutter").forEach((el) => {
        el.style.transform = `translateX(${x}px)`;
      });
    };
    cal.addEventListener("scroll", sync, { passive: true });
    sync();
  }

  function cloneState() {
    return JSON.parse(JSON.stringify(XY.store.state));
  }

  function restoreState(before) {
    if (!before) return;
    XY.store.state = XY.store.normalize(before);
    XY.store.save();
    APP.refresh();
  }

  function taskFromSubtask(sub, parent, date, opts) {
    opts = opts || {};
    let task;
    if (sub.origin) {
      task = XY.model.normalizeTask(JSON.parse(JSON.stringify(sub.origin)));
    } else {
      const start = opts.start || parent.start || "09:00";
      const startMin = U.hmToMin(start);
      task = XY.model.defaultTask({
        title: sub.text || "未命名任务",
        typeId: parent.typeId || "growth",
        date: opts.date || date,
        start,
        end: U.minToHM(Math.min(23 * 60 + 59, startMin + 30)),
      });
    }
    task.title = task.title || sub.text || "未命名任务";
    if (opts.date) {
      task.date = opts.date;
      task.start = opts.start || task.start;
      task.end = opts.end || U.minToHM(Math.min(23 * 60 + 59, U.hmToMin(task.start) + 30));
    } else if (!sub.origin) {
      task.date = date;
      task.start = parent.start || task.start;
      task.end = U.minToHM(Math.min(23 * 60 + 59, U.hmToMin(task.start) + 30));
    }
    if (XY.store.taskById(task.id)) task.id = U.uid("t");
    if (sub.done) {
      if (task.mode === "once") task.done = true;
      else task.completions[task.date] = true;
    }
    task.updatedAt = new Date().toISOString();
    return task;
  }

  const app = {
    view: "week",
    anchor: U.today(),

    refresh() {
      if (!XY.store.state) return;
      clearTouchDrag();
      applyDisplaySettings();
      app.range = M.viewRange(app.view, app.anchor);
      const ctx = {
        state: XY.store.state,
        view: app.view,
        anchor: app.anchor,
        range: app.range,
      };
      renderTopbar(ctx);
      renderBanner(ctx);
      XY.calendar.renderRail(rail, ctx);
      XY.calendar.render(viewRoot, ctx);
      bindTimeAxis();
      document.title = `${M.rangeTitle(app.view, app.anchor)} · 小阳计划桌`;
    },

    setView(view, dateStr) {
      if (!["day", "3day", "week", "month"].includes(view)) return;
      clearDraft();
      if (XY.dialogs) XY.dialogs.closeQuickTask();
      app.view = view;
      if (dateStr) {
        const d = U.parseYMD(dateStr);
        if (d) app.anchor = d;
      }
      persistView();
      app.refresh();
    },

    go(dateStr) {
      const d = U.parseYMD(dateStr);
      if (!d) return;
      clearDraft();
      if (XY.dialogs) XY.dialogs.closeQuickTask();
      app.anchor = d;
      persistView();
      app.refresh();
    },

    shift(dir) {
      clearDraft();
      if (XY.dialogs) XY.dialogs.closeQuickTask();
      app.anchor = M.shiftAnchor(app.view, app.anchor, dir);
      persistView();
      app.refresh();
    },

    nudgeDays(days) {
      if (!days) return;
      clearDraft();
      if (XY.dialogs) XY.dialogs.closeQuickTask();
      const next = new Date(app.anchor.getFullYear(), app.anchor.getMonth(), app.anchor.getDate() + days);
      app.anchor = next;
      persistView();
      app.refresh();
    },

    today() {
      clearDraft();
      if (XY.dialogs) XY.dialogs.closeQuickTask();
      app.anchor = U.today();
      persistView();
      app.refresh();
    },

    newTask(opts) {
      clearDraft();
      if (XY.dialogs) XY.dialogs.closeQuickTask();
      XY.editor.open(opts || { date: U.ymd(app.anchor) });
    },

    detachSubtask(parentId, date, subId, opts) {
      const parent = XY.store.taskById(parentId);
      if (!parent) return null;
      const before = cloneState();
      const sub = XY.store.takeSubtask(parentId, subId);
      if (!sub) return null;
      const task = taskFromSubtask(sub, parent, date, opts || {});
      XY.store.state.tasks.push(task);
      XY.store.save();
      APP.refresh();
      XY.dialogs.toast(`已移出「${task.title}」为独立任务`, {
        action: {
          label: "撤销",
          onClick: () => restoreState(before),
        },
      });
      return task;
    },

    beginSubtaskDrag(parentId, date, subId, startX, startY, onDone) {
      const parent = XY.store.taskById(parentId);
      if (!parent) return false;
      const ex = parent.exceptions && parent.exceptions[date];
      const active = ex && Array.isArray(ex.subtasks) ? ex.subtasks : parent.subtasks;
      const sub = (active || []).find((s) => s.id === subId) ||
        (parent.subtasks || []).find((s) => s.id === subId);
      if (!sub) return false;
      XY.dialogs.hideQuickTaskForDrag();

      const ghost = document.createElement("div");
      ghost.className = "subtask-drag-ghost";
      ghost.textContent = sub.text || "子任务";
      document.body.appendChild(ghost);
      document.body.classList.add("is-dragging");
      const oldTouchAction = document.body.style.touchAction;
      document.body.style.touchAction = "none";
      let targetEvent = null;
      let targetDay = null;
      let lastX = startX;
      let lastY = startY;
      let moved = false;

      function placeGhost() {
        ghost.style.left = lastX + "px";
        ghost.style.top = lastY + "px";
      }

      function clearTargets() {
        document.querySelectorAll(".is-nest-target, .is-subtask-drop").forEach((el) => {
          el.classList.remove("is-nest-target", "is-subtask-drop");
        });
        targetEvent = null;
        targetDay = null;
      }

      function move(e) {
        lastX = e.clientX;
        lastY = e.clientY;
        if (Math.hypot(lastX - startX, lastY - startY) > 5) moved = true;
        placeGhost();
        e.preventDefault();
        clearTargets();
        const hits = document.elementsFromPoint(lastX, lastY) || [];
        for (const hit of hits) {
          const ev = hit.closest && hit.closest(".event");
          if (ev && ev.getAttribute("data-id") !== parentId) {
            targetEvent = ev;
            ev.classList.add("is-nest-target");
            return;
          }
          const day = hit.closest && hit.closest(".day-col, .month-cell");
          if (day) {
            targetDay = day;
            day.classList.add("is-subtask-drop");
            return;
          }
        }
      }

      function dropTarget() {
        if (targetEvent) {
          const targetId = targetEvent.getAttribute("data-id");
          const targetTask = XY.store.taskById(targetId);
          if (!targetTask || targetId === parentId) return;
          const before = cloneState();
          const moved = XY.store.takeSubtask(parentId, subId);
          if (!moved) return;
          if ((targetTask.subtasks || []).some((s) => s.id === moved.id)) moved.id = U.uid("s");
          XY.store.attachSubtask(targetId, moved);
          APP.refresh();
          XY.dialogs.toast(`已移到「${targetTask.title}」下`, {
            action: { label: "撤销", onClick: () => restoreState(before) },
          });
          return;
        }
        if (targetDay) {
          const dropDate = targetDay.getAttribute("data-date");
          let dropStart = parent.start || "09:00";
          if (targetDay.classList.contains("day-col")) {
            const rect = targetDay.getBoundingClientRect();
            const mins = U.clamp(
              Math.round((((lastY - rect.top) / rect.height) * 1440) / 15) * 15,
              0, 23 * 60 + 45
            );
            dropStart = U.minToHM(mins);
          }
          app.detachSubtask(parentId, date, subId, {
            date: dropDate,
            start: dropStart,
            end: U.minToHM(Math.min(23 * 60 + 59, U.hmToMin(dropStart) + 30)),
          });
        }
      }

      function finish(e) {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", finish);
        window.removeEventListener("pointercancel", cancel);
        ghost.remove();
        document.body.classList.remove("is-dragging");
        document.body.style.touchAction = oldTouchAction;
        if (e.type === "pointerup" && moved) dropTarget();
        clearTargets();
        XY.dialogs.closeQuickTask({ force: true });
        layerDone();
      }

      function cancel() {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", finish);
        window.removeEventListener("pointercancel", cancel);
        ghost.remove();
        document.body.classList.remove("is-dragging");
        document.body.style.touchAction = oldTouchAction;
        clearTargets();
        XY.dialogs.closeQuickTask({ force: true });
        layerDone();
      }

      function layerDone() {
        if (typeof onDone === "function") onDone();
      }

      placeGhost();
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", finish);
      window.addEventListener("pointercancel", cancel);
      return true;
    },
  };
  let installPrompt = null;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    installPrompt = e;
  });
  window.addEventListener("appinstalled", () => {
    installPrompt = null;
    if (XY.dialogs) XY.dialogs.toast("已经安装到桌面");
  });

  app.install = async function () {
    if (installPrompt) {
      installPrompt.prompt();
      try { await installPrompt.userChoice; } catch (err) { /* 忽略 */ }
      installPrompt = null;
      return;
    }
    const ua = navigator.userAgent || "";
    const isIOS = /iPad|iPhone|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if (isIOS) {
      XY.dialogs.toast("iPad / iPhone：点 Safari 底部的分享按钮，再选“添加到主屏幕”。");
    } else {
      XY.dialogs.toast("手机浏览器菜单里选“安装应用”或“添加到主屏幕”；局域网 HTTP 地址可能只能添加书签。");
    }
  };

  window.APP = app;

  /* ------------------------------------------------------------------ *
   * 顶栏
   * ------------------------------------------------------------------ */

  function renderTopbar(ctx) {
    const tabs = VIEWS.map((v) => `<button class="tab ${app.view === v.id ? "is-active" : ""}" role="tab" aria-selected="${app.view === v.id}" data-act="view" data-view="${v.id}" title="${v.label}视图（${v.key}）">
      ${v.label}<span class="tab-key">${v.key}</span>
    </button>`).join("");

    topbar.innerHTML = `<div class="topbar-brand">
        ${XY.calendar.sunSVG("brand-sun")}
        <span>小阳计划桌</span>
      </div>
      <div class="view-tabs" role="tablist" aria-label="切换视图">${tabs}</div>
      <div class="date-nav">
        <button class="icon-btn" data-act="prev" title="往前一段（←）" aria-label="往前一段">${XY.calendar.icon("chev-left")}</button>
        <button class="today-btn" data-act="today" title="回到今天（T）">今天</button>
        <button class="icon-btn" data-act="next" title="往后一段（→）" aria-label="往后一段">${XY.calendar.icon("chev-right")}</button>
      </div>
      <div class="range">
        <div class="range-title">${E(M.rangeTitle(app.view, app.anchor))}</div>
        <div class="range-sub">${E(M.rangeSub(app.view, app.anchor))}</div>
      </div>
      ${app.view === "week" ? `<div class="mobile-week-nav">
        <button class="icon-btn" data-act="week-scroll" data-dir="-1" aria-label="往前看">${XY.calendar.icon("chev-left")}</button>
        <span>左右滑动 / 点箭头看周五–周日</span>
        <button class="icon-btn" data-act="week-scroll" data-dir="1" aria-label="往后看">${XY.calendar.icon("chev-right")}</button>
      </div>` : ""}
      <div class="topbar-spacer"></div>
      <div class="topbar-right">
        <button class="icon-btn" data-act="diary" title="今日日记（J）" aria-label="今日日记">${XY.calendar.icon("note")}</button>
        <button class="icon-btn" data-act="anniversaries" title="纪念日 / 生日" aria-label="纪念日 / 生日">${XY.calendar.icon("gift")}</button>
        <button class="icon-btn" data-act="import" title="导入课表" aria-label="导入课表">${XY.calendar.icon("table")}</button>
        <button class="icon-btn" data-act="settings" title="设置与备份" aria-label="设置与备份">${XY.calendar.icon("settings")}</button>
        <button class="btn btn-primary" data-act="new-task" data-date="${U.ymd(app.anchor)}" title="新建任务（N）">
          ${XY.calendar.icon("plus")}<span>新建任务</span>
        </button>
      </div>`;
  }

  /* ------------------------------------------------------------------ *
   * 示例横幅
   * ------------------------------------------------------------------ */

  function renderBanner(ctx) {
    const demoCount = XY.store.state.tasks.filter((t) => t.demo).length;
    if (!demoCount || XY.store.state.settings.bannerDismissed) {
      bannerHost.innerHTML = "";
      return;
    }
    bannerHost.innerHTML = `<div class="banner">
      ${XY.calendar.sunSVG("banner-icon")}
      <div class="banner-text"><b>示例任务已经铺好。</b> 右键单击或长按空白时间段添加任务；把你的课表贴进来，每门课会自动变成一条长期任务。</div>
      <div class="banner-actions">
        <button class="btn btn-primary" data-act="import">导入课表</button>
        <button class="btn btn-quiet" data-act="clear-demo">清除示例</button>
        <button class="banner-close" data-act="dismiss-banner" aria-label="关闭提示">${XY.calendar.icon("close")}</button>
      </div>
    </div>`;
  }

  /* ------------------------------------------------------------------ *
   * 持久化视图
   * ------------------------------------------------------------------ */

  function persistView() {
    const s = XY.store.state.settings;
    s.view = app.view;
    s.anchor = U.ymd(app.anchor);
    XY.store.save({ sync: false });
  }

  /* ------------------------------------------------------------------ *
   * 点击
   * ------------------------------------------------------------------ */

  document.addEventListener("click", (e) => {
    if (e.target.closest(".drawer-layer") || e.target.closest(".modal-layer") || e.target.closest(".lightbox")) return;
    if (draft && !e.target.closest(".draft-box, .draft-toolbar") && Date.now() > suppressDraftClearUntil) {
      clearDraft();
    }
    const el = e.target.closest("[data-act]");
    if (!el) return;
    if (suppressClick && ["event", "diary"].includes(el.getAttribute("data-act"))) {
      suppressClick = false;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const act = el.getAttribute("data-act");
    if (draft && act !== "confirm-draft" && act !== "cancel-draft") clearDraft();

    if (act === "confirm-draft") {
      e.preventDefault();
      e.stopPropagation();
      const selected = draft;
      if (!selected) return;
      const { date, start, end } = selected;
      clearDraft();
      XY.editor.open({ date, startMin: start, endMin: end });
      return;
    }
    if (act === "cancel-draft") {
      e.preventDefault();
      e.stopPropagation();
      clearDraft();
      return;
    }
    if (act === "view") { e.preventDefault(); app.setView(el.getAttribute("data-view")); return; }
    if (act === "prev") { e.preventDefault(); app.shift(-1); return; }
    if (act === "next") { e.preventDefault(); app.shift(1); return; }
    if (act === "week-scroll") {
      e.preventDefault();
      const cal = document.querySelector(".cal");
      if (cal) {
        const step = Math.max(120, Math.round(cal.clientWidth * 0.72));
        cal.scrollBy({ left: step * Number(el.getAttribute("data-dir") || 1), behavior: "smooth" });
      }
      return;
    }
    if (act === "today") { e.preventDefault(); app.today(); return; }
    if (act === "new-task") {
      e.preventDefault();
      app.newTask({ date: el.getAttribute("data-date") || U.ymd(app.anchor) });
      return;
    }
    if (act === "import") { e.preventDefault(); XY.dialogs.openImport(); return; }
    if (act === "settings") { e.preventDefault(); XY.dialogs.openSettings(); return; }
    if (act === "anniversaries") { e.preventDefault(); XY.dialogs.openAnniversaries(); return; }
    if (act === "open-anniversary") { e.preventDefault(); XY.dialogs.openAnniversaries(el.getAttribute("data-id")); return; }
    if (act === "go-day") { e.preventDefault(); app.setView("day", el.getAttribute("data-date")); return; }
    if (act === "month-cell") { e.preventDefault(); app.setView("day", el.getAttribute("data-date")); return; }
    if (act === "filter-type") {
      e.preventDefault();
      const id = el.getAttribute("data-type");
      const hidden = XY.store.state.settings.hiddenTypes;
      const idx = hidden.indexOf(id);
      if (idx >= 0) hidden.splice(idx, 1); else hidden.push(id);
      XY.store.save();
      app.refresh();
      return;
    }
    if (act === "diary") {
      e.preventDefault();
      XY.dialogs.openDiary(el.getAttribute("data-date") || U.todayStr());
      return;
    }
    if (act === "event") {
      e.preventDefault();
      XY.dialogs.openQuickTask({
        taskId: el.getAttribute("data-id"),
        date: el.getAttribute("data-date"),
        anchorEl: el,
      });
      return;
    }
    if (act === "toggle-subtask") {
      e.preventDefault();
      e.stopPropagation();
      const task = XY.store.taskById(el.getAttribute("data-id"));
      if (!task) return;
      const date = el.getAttribute("data-date");
      const occurrence = XY.model.occurrenceOn(task, date);
      if (!occurrence) return;
      const subtasks = JSON.parse(JSON.stringify(occurrence.subtasks || []));
      const sub = subtasks.find((s) => s.id === el.getAttribute("data-sub-id"));
      if (!sub) return;
      sub.done = !sub.done;
      if (task.mode === "long") {
        task.exceptions = task.exceptions || {};
        const prev = task.exceptions[date];
        task.exceptions[date] = Object.assign({}, prev || {}, { subtasks });
      } else {
        task.subtasks = subtasks;
      }
      task.updatedAt = new Date().toISOString();
      XY.store.save();
      app.refresh();
      return;
    }
    if (act === "toggle-done") {
      e.preventDefault();
      e.stopPropagation();
      const id = el.getAttribute("data-id");
      const date = el.getAttribute("data-date");
      const task = XY.store.taskById(id);
      if (!task) return;
      XY.store.toggleDone(id, date);
      app.refresh();
      return;
    }
    if (act === "clear-demo") {
      e.preventDefault();
      XY.store.removeDemo();
      app.refresh();
      XY.dialogs.toast("示例任务已清除");
      return;
    }
    if (act === "dismiss-banner") {
      e.preventDefault();
      XY.store.state.settings.bannerDismissed = true;
      XY.store.save();
      renderBanner();
      return;
    }
  });

  /* ------------------------------------------------------------------ *
   * 点击空白 → 半小时时间框 → 拖上下边缘调整 → 确认后编辑
   * ------------------------------------------------------------------ */

  function snapQuarter(min) {
    return Math.round(min / 15) * 15;
  }

  function clearDraft() {
    if (!draft) return;
    if (draft.box && draft.box.parentNode) draft.box.remove();
    if (draft.toolbar && draft.toolbar.parentNode) draft.toolbar.remove();
    draft = null;
  }

  function paintDraft() {
    if (!draft) return;
    const rect = draft.col.getBoundingClientRect();
    if (!rect.height) return;
    const topPct = (draft.start / 1440) * 100;
    const heightPct = ((draft.end - draft.start) / 1440) * 100;
    draft.box.style.top = topPct.toFixed(4) + "%";
    draft.box.style.height = Math.max(heightPct, 1.2).toFixed(4) + "%";
    draft.box.querySelector(".draft-box-label").textContent = `${U.clock(draft.start)}–${U.clock(draft.end)}`;

    let toolbarTop = (draft.end / 1440) * rect.height + 7;
    if (toolbarTop + 40 > rect.height) toolbarTop = Math.max(2, (draft.start / 1440) * rect.height - 42);
    draft.toolbar.style.top = toolbarTop.toFixed(0) + "px";
  }

  function beginDraftEdge(mode, e) {
    if (!draft) return;
    e.preventDefault();
    e.stopPropagation();
    const startRect = draft.col.getBoundingClientRect();

    function move(mv) {
      if (!draft) return;
      const rect = draft.col.getBoundingClientRect();
      if (!rect.height) return;
      mv.preventDefault();
      const minute = U.clamp(snapQuarter(((mv.clientY - startRect.top) / startRect.height) * 1440), 0, 23 * 60 + 59);
      if (mode === "start") {
        draft.start = U.clamp(Math.min(minute, draft.end - 15), 0, 23 * 60 + 45);
      } else {
        draft.end = U.clamp(Math.max(minute, draft.start + 15), 15, 23 * 60 + 59);
      }
      paintDraft();
    }

    function up() {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      suppressDraftClearUntil = Date.now() + 350;
      if (draft && draft.start === draft.end) {
        draft.end = Math.min(23 * 60 + 59, draft.start + 30);
        paintDraft();
      }
    }

    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  function startDraft(e, col) {
    clearDraft();
    const rect = col.getBoundingClientRect();
    if (rect.height < 50) return;
    const start = U.clamp(snapQuarter(((e.clientY - rect.top) / rect.height) * 1440), 0, 23 * 60 + 30);
    const end = Math.min(23 * 60 + 59, start + 30);
    const box = document.createElement("div");
    box.className = "draft-box";
    box.innerHTML = `<span class="draft-box-label"></span>
      <span class="draft-handle is-top" data-draft-edge="start" title="拖动调整开始时间"><i></i></span>
      <span class="draft-handle is-bottom" data-draft-edge="end" title="拖动调整结束时间"><i></i></span>`;
    const toolbar = document.createElement("div");
    toolbar.className = "draft-toolbar";
    toolbar.innerHTML = `<button type="button" class="draft-ok" data-act="confirm-draft">＋ 新建任务</button><button type="button" class="draft-cancel" data-act="cancel-draft" aria-label="取消">×</button>`;
    col.appendChild(box);
    col.appendChild(toolbar);
    draft = {
      date: col.getAttribute("data-date"),
      start,
      end,
      box,
      toolbar,
      col,
    };
    box.querySelector('[data-draft-edge="start"]').addEventListener("pointerdown", (evt) => beginDraftEdge("start", evt));
    box.querySelector('[data-draft-edge="end"]').addEventListener("pointerdown", (evt) => beginDraftEdge("end", evt));
    paintDraft();
    suppressDraftClearUntil = Date.now() + 350;
  }

  let touchDraftStart = null;
  let longPressTimer = 0;
  let viewSwipe = null;
  let lastTap = { time: 0, id: "" };
  let touchDragEvent = null;

  function clearTouchDrag() {
    if (!touchDragEvent) return;
    touchDragEvent.classList.remove("is-touch-drag");
    touchDragEvent = null;
  }

  function toggleTouchDrag(ev) {
    if (touchDragEvent === ev) {
      clearTouchDrag();
      return;
    }
    clearTouchDrag();
    touchDragEvent = ev;
    ev.classList.add("is-touch-drag");
    XY.dialogs.toast("拖动模式：上下拖动任务，拉下边缘改时长；点其他位置退出");
  }

  function animateViewEnter(dir) {
    const el = viewRoot.querySelector(".cal, .month");
    if (!el) return;
    el.classList.remove("view-enter-left", "view-enter-right");
    void el.offsetWidth;
    el.classList.add(dir > 0 ? "view-enter-right" : "view-enter-left");
    setTimeout(() => el.classList.remove("view-enter-left", "view-enter-right"), 260);
  }

  function shiftViewBySwipe(dir, days) {
    if (days === 1) app.nudgeDays(dir);
    else app.shift(dir);
    animateViewEnter(dir);
  }

  document.addEventListener("pointerdown", (e) => {
    if (!touchDragEvent) return;
    if (touchDragEvent.contains(e.target)) return;
    if (e.target.closest(".event-grip")) return;
    clearTouchDrag();
  }, true);

  document.addEventListener("click", (e) => {
    if (!touchDragEvent) return;
    if (e.target.closest(".event-grip")) return;
    clearTouchDrag();
  }, true);

  viewRoot.addEventListener("touchstart", (e) => {
    if (e.touches.length !== 1) return;
    if (e.target.closest(".quick-edit, .modal-layer, .drawer")) return;
    const cal = document.querySelector(".cal");
    viewSwipe = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
      time: Date.now(),
      view: app.view,
      left: cal ? cal.scrollLeft : 0,
      cal,
      horizontal: null,
      moved: false,
    };
  }, { passive: true });

  viewRoot.addEventListener("touchmove", (e) => {
    if (!viewSwipe || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - viewSwipe.x;
    const dy = e.touches[0].clientY - viewSwipe.y;
    if (viewSwipe.horizontal === null && (Math.abs(dx) > 7 || Math.abs(dy) > 7)) {
      viewSwipe.horizontal = Math.abs(dx) > Math.abs(dy) * 1.15;
    }
    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) viewSwipe.moved = true;
    if (!viewSwipe.horizontal) return;
    if (e.cancelable) e.preventDefault();
    // 周视图保留可横向滚动看完整 7 天；三日/日/月视图整页翻页。
    if (viewSwipe.view === "week" && viewSwipe.cal) {
      viewSwipe.cal.scrollLeft = viewSwipe.left - dx;
    }
  }, { passive: false });

  viewRoot.addEventListener("touchend", (e) => {
    const swipe = viewSwipe;
    viewSwipe = null;
    if (!swipe) return;
    const touch = e.changedTouches && e.changedTouches[0];
    const dx = touch ? touch.clientX - swipe.x : 0;
    const dy = touch ? touch.clientY - swipe.y : 0;
    const duration = Date.now() - swipe.time;
    const horizontal = swipe.horizontal && Math.abs(dx) > Math.abs(dy);
    if (horizontal && swipe.moved) {
      const distance = Math.abs(dx);
      const dir = dx < 0 ? 1 : -1;
      const navigate = () => {
        suppressClick = true;
        setTimeout(() => { suppressClick = false; }, 220);
      };
      if (swipe.view === "week" && distance > 64 && duration < 500) {
        navigate();
        shiftViewBySwipe(dir, 0);
        return;
      }
      if (swipe.view === "3day" && distance > 24) {
        navigate();
        // 轻微滑动平移一天，大幅滑动才平移三天。
        shiftViewBySwipe(dir, distance >= 95 ? 3 : 1);
        return;
      }
      if (swipe.view === "day" && distance > 32) {
        navigate();
        shiftViewBySwipe(dir, 1);
        return;
      }
      if (swipe.view === "month" && distance > 32) {
        navigate();
        shiftViewBySwipe(dir, 0);
        return;
      }
    }
    if (!swipe.moved) {
      const ev = e.target.closest(".event, .m-chip");
      if (ev && !e.target.closest(".event-sub, .event-tools, .resize-handle")) {
        const id = ev.getAttribute("data-id");
        const now = Date.now();
        if (now - lastTap.time < 340 && lastTap.id === id) {
          suppressClick = true;
          setTimeout(() => { suppressClick = false; }, 220);
          lastTap = { time: 0, id: "" };
          XY.dialogs.closeQuickTask();
          XY.editor.open({ taskId: id });
          return;
        }
        lastTap = { time: now, id };
      }
    }
  }, { passive: true });

  viewRoot.addEventListener("touchcancel", () => { viewSwipe = null; }, { passive: true });

  function cancelLongPress() {
    if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = 0; }
    touchDraftStart = null;
  }

  viewRoot.addEventListener("pointerdown", (e) => {
    if (e.target.closest(".draft-box, .draft-toolbar, .event, .diary-block")) return;
    const col = e.target.closest(".day-col");
    if (!col) return;
    if (e.pointerType !== "touch") return;
    const scroller = document.querySelector(".cal-scroll");
    touchDraftStart = {
      x: e.clientX,
      y: e.clientY,
      scroll: scroller ? scroller.scrollTop : 0,
      col,
    };
    if (longPressTimer) clearTimeout(longPressTimer);
    longPressTimer = setTimeout(() => {
      const start = touchDraftStart;
      longPressTimer = 0;
      touchDraftStart = null;
      if (!start || !start.col.isConnected) return;
      const sc = document.querySelector(".cal-scroll");
      if (sc && Math.abs(sc.scrollTop - start.scroll) > 4) return;
      startDraft({ clientY: start.y }, start.col);
      if (navigator.vibrate) { try { navigator.vibrate(12); } catch (err) { /* 忽略 */ } }
    }, 560);
  });

  viewRoot.addEventListener("pointermove", (e) => {
    if (!touchDraftStart || e.pointerType !== "touch") return;
    const scroller = document.querySelector(".cal-scroll");
    if (Math.hypot(e.clientX - touchDraftStart.x, e.clientY - touchDraftStart.y) > 10 ||
      (scroller && Math.abs(scroller.scrollTop - touchDraftStart.scroll) > 4)) {
      cancelLongPress();
    }
  });

  viewRoot.addEventListener("pointerup", () => cancelLongPress());
  viewRoot.addEventListener("pointercancel", () => cancelLongPress());

  viewRoot.addEventListener("contextmenu", (e) => {
    if (draft) { e.preventDefault(); return; }
    if (e.target.closest(".event, .diary-block, .draft-box, .draft-toolbar")) return;
    const col = e.target.closest(".day-col");
    if (!col) return;
    e.preventDefault();
    startDraft(e, col);
  });

  /* ------------------------------------------------------------------ *
   * 拖动：单次任务改时间 / 拖下边缘改时长
   * ------------------------------------------------------------------ */

  function beginDiaryDrag(e, handle) {
    const block = handle.closest(".diary-block");
    const day = handle.closest(".day-col");
    const diary = block && XY.store.diaryFor(block.getAttribute("data-date"));
    if (!block || !day || !diary || !diary.sleepStart || !diary.sleepEnd) return;
    const date = block.getAttribute("data-date");
    const rect = day.getBoundingClientRect();
    const edge = handle.getAttribute("data-diary-edge");
    const prev = JSON.parse(JSON.stringify(diary));
    const startMin0 = U.hmToMin(diary.sleepStart);
    const endMin0 = U.hmToMin(diary.sleepEnd);
    const shownStart = startMin0 < endMin0 ? startMin0 : 0;
    const shownEnd = endMin0;
    let startMin = shownStart;
    let endMin = shownEnd;
    let moved = false;
    let raf = 0;

    function paint() {
      raf = 0;
      block.style.top = ((startMin / 1440) * 100).toFixed(4) + "%";
      block.style.height = (((endMin - startMin) / 1440) * 100).toFixed(4) + "%";
      const label = block.querySelector(".diary-label");
      const badge = block.querySelector(".diary-sleep");
      const text = `${U.minToHM(startMin)}–${U.minToHM(endMin)}`;
      if (label) label.textContent = `日记 · 睡眠 ${text}`;
      if (badge) badge.textContent = `睡眠 ${text}`;
    }

    function move(mv) {
      const mins = U.clamp(
        Math.round((((mv.clientY - rect.top) / rect.height) * 1440) / 15) * 15,
        0, 23 * 60 + 59
      );
      if (edge === "start") startMin = Math.min(mins, endMin - 15);
      else endMin = Math.max(mins, startMin + 15);
      if (!moved && Math.abs(mins - (edge === "start" ? shownStart : shownEnd)) < 3) return;
      moved = true;
      mv.preventDefault();
      document.body.classList.add("is-dragging");
      if (!raf) raf = requestAnimationFrame(paint);
    }

    function up() {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      document.body.classList.remove("is-dragging");
      if (!moved) return;
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 220);
      const sleepStart = U.minToHM(startMin);
      const sleepEnd = U.minToHM(endMin);
      XY.store.upsertDiary(date, { sleepStart, sleepEnd });
      APP.refresh();
      XY.dialogs.toast(`睡眠时间已改为 ${sleepStart}–${sleepEnd}`, {
        action: {
          label: "撤销",
          onClick: () => {
            XY.store.upsertDiary(date, {
              sleepStart: prev.sleepStart || "",
              sleepEnd: prev.sleepEnd || "",
            });
            APP.refresh();
          },
        },
      });
    }

    e.preventDefault();
    e.stopPropagation();
    suppressClick = true;
    setTimeout(() => { suppressClick = false; }, 260);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  function moveTaskOccurrence(task, fromDate, toDate, startMin, endMin) {
    if (!task) return false;
    const before = cloneState();
    const start = U.minToHM(startMin);
    const end = U.minToHM(endMin);
    if (task.mode === "once") {
      task.date = toDate;
      task.start = start;
      task.end = end;
      task.updatedAt = new Date().toISOString();
    } else {
      const occ = XY.model.occurrenceOn(task, fromDate);
      if (!occ) return false;
      task.exceptions = task.exceptions || {};
      task.exceptions[fromDate] = Object.assign({}, task.exceptions[fromDate] || {}, { deleted: true });
      const clone = XY.model.defaultTask({
        id: U.uid("t"),
        title: occ.title,
        typeId: task.typeId,
        mode: "once",
        date: toDate,
        start,
        end,
        location: occ.location,
        notes: occ.notes,
        subtasks: JSON.parse(JSON.stringify(occ.subtasks || [])),
        imageIds: (task.imageIds || []).slice(),
        done: occ.done,
        feeling: occ.feeling || "",
        satisfaction: occ.satisfaction || "",
      });
      clone.updatedAt = new Date().toISOString();
      XY.store.state.tasks.push(clone);
      task.updatedAt = new Date().toISOString();
    }
    XY.store.save();
    APP.refresh();
    XY.dialogs.toast(`已移到 ${U.cnDate(U.parseYMD(toDate))} ${U.clock(startMin)}–${U.clock(endMin)}`, {
      action: {
        label: "撤销",
        onClick: () => restoreState(before),
      },
    });
    return true;
  }

  function beginDrag(e, ev) {
    const task = XY.store.taskById(ev.getAttribute("data-id"));
    if (!task) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const col = ev.closest(".day-col");
    if (!col) return;
    const rect = col.getBoundingClientRect();
    if (rect.height < 50) return;

    const date = ev.getAttribute("data-date");
    const isLong = task.mode === "long";
    const origStart = Number(ev.getAttribute("data-start"));
    const origEnd = Number(ev.getAttribute("data-end"));
    const duration = Math.max(10, origEnd - origStart);
    const startY = e.clientY;
    const startX = e.clientX;
    const meta = ev.querySelector(".event-meta > span:first-child");
    let moved = false;
    let lastStart = origStart;
    let raf = 0;
    let nestTarget = null;
    let lastAlt = !!e.altKey;
    let dropCol = col;
    let dropDate = date;
    const touchMode = ev.classList.contains("is-touch-drag");

    function paint() {
      raf = 0;
      ev.style.top = ((lastStart / 1440) * 100).toFixed(4) + "%";
      if (meta) meta.textContent = `${U.clock(lastStart)}–${U.clock(lastStart + duration)}`;
    }

    function findNestTarget(x, y) {
      const hits = document.elementsFromPoint(x, y) || [];
      for (const hit of hits) {
        const candidate = hit.closest && hit.closest(".event");
        if (candidate && candidate !== ev) return candidate;
      }
      return null;
    }

    function setNestTarget(next) {
      if (nestTarget === next) return;
      if (nestTarget) nestTarget.classList.remove("is-nest-target");
      nestTarget = next;
      if (nestTarget) nestTarget.classList.add("is-nest-target");
    }

    function findDayCol(x, y) {
      const hits = document.elementsFromPoint(x, y) || [];
      for (const hit of hits) {
        const day = hit.closest && hit.closest(".day-col");
        if (day) return day;
      }
      return null;
    }

    function setDropDay(day) {
      if (dropCol === day) return;
      if (dropCol) dropCol.classList.remove("is-day-drop");
      dropCol = day || col;
      dropDate = dropCol.getAttribute("data-date");
      if (dropCol !== col) dropCol.classList.add("is-day-drop");
    }

    function clearDropDay() {
      if (dropCol) dropCol.classList.remove("is-day-drop");
      dropCol = col;
      dropDate = date;
    }

    function move(mv) {
      lastAlt = !!mv.altKey;
      const day = findDayCol(mv.clientX, mv.clientY);
      if (day && day !== col) setDropDay(day);
      else if (!day) setDropDay(col);
      if (touchMode || lastAlt) setNestTarget(findNestTarget(mv.clientX, mv.clientY));
      else setNestTarget(null);
      const dy = mv.clientY - startY;
      const dx = mv.clientX - startX;
      if (!moved && Math.abs(dy) < 5 && Math.abs(dx) < 5) return;
      moved = true;
      mv.preventDefault();
      document.body.classList.add("is-dragging");
      const delta = Math.round((dy / rect.height) * 1440 / 15) * 15;
      lastStart = U.clamp(origStart + delta, 0, Math.max(0, 23 * 60 + 59 - duration));
      if (!raf) raf = requestAnimationFrame(paint);
    }

    function up(evt) {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      document.body.classList.remove("is-dragging");
      if (evt && evt.type === "pointercancel") {
        setNestTarget(null);
        clearDropDay();
        return;
      }
      const canNest = nestTarget && (touchMode || lastAlt || !!(evt && evt.altKey));
      if (canNest) {
        const targetTaskId = nestTarget.getAttribute("data-id");
        const targetTask = XY.store.taskById(targetTaskId);
        const targetLabel = targetTask ? targetTask.title : "任务";
        setNestTarget(null);
        if (targetTaskId && targetTaskId !== task.id) {
          const before = JSON.parse(JSON.stringify(XY.store.state));
          if (XY.store.nestTask(task.id, targetTaskId)) {
            APP.refresh();
            XY.dialogs.toast(`已放入「${targetLabel}」作为子任务`, {
              action: {
                label: "撤销",
                onClick: () => {
                  XY.store.state = XY.store.normalize(before);
                  XY.store.save();
                  APP.refresh();
                },
              },
            });
          }
        }
        suppressClick = true;
        setTimeout(() => { suppressClick = false; }, 160);
        clearDropDay();
        return;
      }
      setNestTarget(null);
      if (!moved) { clearDropDay(); return; }
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 160);
      if (dropDate && dropDate !== date) {
        const targetDate = dropDate;
        const targetStart = lastStart;
        clearDropDay();
        moveTaskOccurrence(XY.store.taskById(task.id), date, targetDate, targetStart, targetStart + duration);
        return;
      }
      clearDropDay();
      const fresh = XY.store.taskById(task.id);
      if (!fresh) return;
      const oldStart = fresh.start;
      const oldEnd = fresh.end;
      const prevException = fresh.exceptions && fresh.exceptions[date];
      if (isLong) {
        fresh.exceptions = fresh.exceptions || {};
        fresh.exceptions[date] = Object.assign({}, prevException || {}, {
          start: U.minToHM(lastStart),
          end: U.minToHM(lastStart + duration),
          deleted: false,
        });
      } else {
        fresh.start = U.minToHM(lastStart);
        fresh.end = U.minToHM(lastStart + duration);
      }
      XY.store.save();
      APP.refresh();
      const dayLabel = U.cnDate(U.parseYMD(date));
      XY.dialogs.toast(isLong ? `已调整 ${dayLabel} 这一次的时间` : `已移到 ${U.clock(lastStart)}–${U.clock(lastStart + duration)}`, {
        action: {
          label: "撤销",
          onClick: () => {
            const t = XY.store.taskById(task.id);
            if (!t) return;
            if (isLong) {
              if (prevException) t.exceptions[date] = prevException;
              else delete t.exceptions[date];
            } else {
              t.start = oldStart;
              t.end = oldEnd;
            }
            XY.store.save();
            APP.refresh();
          },
        },
      });
    }

    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  function beginResize(e, ev) {
    const task = XY.store.taskById(ev.getAttribute("data-id"));
    if (!task) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const col = ev.closest(".day-col");
    if (!col) return;
    const rect = col.getBoundingClientRect();
    if (rect.height < 50) return;

    const date = ev.getAttribute("data-date");
    const isLong = task.mode === "long";
    const startMin = Number(ev.getAttribute("data-start"));
    const origEnd = Number(ev.getAttribute("data-end"));
    const startY = e.clientY;
    const meta = ev.querySelector(".event-meta > span:first-child");
    let moved = false;
    let lastEnd = origEnd;
    let raf = 0;

    function paint() {
      raf = 0;
      ev.style.height = (((lastEnd - startMin) / 1440) * 100).toFixed(4) + "%";
      if (meta) meta.textContent = `${U.clock(startMin)}–${U.clock(lastEnd)}`;
    }

    function move(mv) {
      const dy = mv.clientY - startY;
      if (!moved && Math.abs(dy) < 3) return;
      moved = true;
      mv.preventDefault();
      document.body.classList.add("is-dragging");
      const delta = Math.round((dy / rect.height) * 1440 / 15) * 15;
      lastEnd = U.clamp(origEnd + delta, startMin + 15, 23 * 60 + 59);
      if (!raf) raf = requestAnimationFrame(paint);
    }

    function up() {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      document.body.classList.remove("is-dragging");
      if (!moved) return;
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 160);
      const fresh = XY.store.taskById(task.id);
      if (!fresh) return;
      const oldEnd = fresh.end;
      const prevException = fresh.exceptions && fresh.exceptions[date];
      if (isLong) {
        fresh.exceptions = fresh.exceptions || {};
        fresh.exceptions[date] = Object.assign({}, prevException || {}, {
          start: U.minToHM(startMin),
          end: U.minToHM(lastEnd),
          deleted: false,
        });
      } else {
        fresh.end = U.minToHM(lastEnd);
      }
      XY.store.save();
      APP.refresh();
      const dayLabel = U.cnDate(U.parseYMD(date));
      XY.dialogs.toast(isLong ? `已调整 ${dayLabel} 这一次的时长` : `时长改为 ${U.clock(startMin)}–${U.clock(lastEnd)}`, {
        action: {
          label: "撤销",
          onClick: () => {
            const t = XY.store.taskById(task.id);
            if (!t) return;
            if (isLong) {
              if (prevException) t.exceptions[date] = prevException;
              else delete t.exceptions[date];
            } else {
              t.end = oldEnd;
            }
            XY.store.save();
            APP.refresh();
          },
        },
      });
    }

    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  viewRoot.addEventListener("pointerdown", (e) => {
    const diaryHandle = e.target.closest("[data-diary-edge]");
    if (diaryHandle) {
      beginDiaryDrag(e, diaryHandle);
      return;
    }
    const ev = e.target.closest(".event");
    if (!ev) return;
    if (e.target.closest(".done-btn") || e.target.closest(".event-detail") || e.target.closest(".event-sub")) return;

    if (e.pointerType === "touch") {
      if (e.target.closest(".event-grip")) {
        e.preventDefault();
        e.stopPropagation();
        suppressClick = true;
        setTimeout(() => { suppressClick = false; }, 260);
        toggleTouchDrag(ev);
        return;
      }
      // 触屏必须先用右上角标识进入拖动模式，避免滚动时误拖。
      if (!ev.classList.contains("is-touch-drag")) return;
      if (e.target.closest("[data-resize]")) {
        e.preventDefault();
        e.stopPropagation();
        beginResize(e, ev);
        return;
      }
      if (e.target.closest(".event-tools")) return;
      beginDrag(e, ev);
      return;
    }

    if (e.target.closest(".event-tools button")) return;
    if (e.target.closest("[data-resize]")) {
      e.preventDefault();
      e.stopPropagation();
      beginResize(e, ev);
      return;
    }
    beginDrag(e, ev);
  });

  viewRoot.addEventListener("dblclick", (e) => {
    const target = e.target.closest(".event, .m-chip");
    if (!target) return;
    if (e.target.closest(".event-sub, .done-btn, .event-tools, .event-grip, .resize-handle")) return;
    e.preventDefault();
    XY.dialogs.closeQuickTask();
    XY.editor.open({ taskId: target.getAttribute("data-id") });
  });

  rail.addEventListener("dblclick", (e) => {
    const item = e.target.closest(".agenda-item, .lt-item");
    if (!item) return;
    e.preventDefault();
    XY.dialogs.closeQuickTask();
    XY.editor.open({ taskId: item.getAttribute("data-id") });
  });

  /* ------------------------------------------------------------------ *
   * 键盘
   * ------------------------------------------------------------------ */

  document.addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    if (XY.editor.isOpen() || document.querySelector(".modal-layer") || document.querySelector(".lightbox")) return;
    if (document.querySelector(".quick-edit") && e.key === "Escape") {
      e.preventDefault();
      XY.dialogs.closeQuickTask();
      return;
    }
    if (e.key === "Escape" && draft) {
      e.preventDefault();
      clearDraft();
      return;
    }
    const active = document.activeElement;
    const typing = active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.tagName === "SELECT" || active.isContentEditable);

    if ((e.key === "Enter" || e.key === " ") && active && active.matches(".event, .month-cell, .diary-block")) {
      e.preventDefault();
      if (active.matches(".diary-block")) {
        XY.dialogs.openDiary(active.getAttribute("data-date"));
        return;
      }
      if (active.matches(".event")) {
        if (e.shiftKey) XY.editor.open({ taskId: active.getAttribute("data-id") });
        else XY.dialogs.openQuickTask({ taskId: active.getAttribute("data-id"), date: active.getAttribute("data-date"), anchorEl: active });
      } else if (active.matches(".month-cell")) {
        app.setView("day", active.getAttribute("data-date"));
      }
      return;
    }
    if (typing) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    const key = e.key.toLowerCase();
    if (e.key === "1" || key === "d") { e.preventDefault(); app.setView("day"); return; }
    if (e.key === "2") { e.preventDefault(); app.setView("3day"); return; }
    if (e.key === "3" || key === "w") { e.preventDefault(); app.setView("week"); return; }
    if (e.key === "4" || key === "m") { e.preventDefault(); app.setView("month"); return; }
    if (key === "t") { e.preventDefault(); app.today(); return; }
    if (key === "n") { e.preventDefault(); app.newTask({ date: U.ymd(app.anchor) }); return; }
    if (key === "l") { e.preventDefault(); app.newTask({ date: U.ymd(app.anchor), mode: "long" }); return; }
    if (key === "j") { e.preventDefault(); XY.dialogs.openDiary(U.todayStr()); return; }
    if (key === "s") { e.preventDefault(); XY.dialogs.openSettings(); return; }
    if (key === "i") { e.preventDefault(); XY.dialogs.openImport(); return; }
    if (key === "a") { e.preventDefault(); XY.dialogs.openAnniversaries(); return; }
    if (key === "g") { e.preventDefault(); XY.dialogs.openJumpDate((date) => app.go(date)); return; }
    if (e.key === "?") { e.preventDefault(); XY.dialogs.openShortcuts(); return; }
    if (e.key === "ArrowLeft") { e.preventDefault(); app.shift(-1); return; }
    if (e.key === "ArrowRight") { e.preventDefault(); app.shift(1); return; }
    if (e.key === "Home") {
      e.preventDefault();
      const sc = document.querySelector(".cal-scroll");
      if (sc) sc.scrollTop = (7 * 60 / 1440) * sc.scrollHeight;
      return;
    }
    if (e.key === "PageUp" || e.key === "PageDown") {
      const sc = document.querySelector(".cal-scroll");
      if (!sc) return;
      e.preventDefault();
      sc.scrollBy({ top: (e.key === "PageDown" ? 1 : -1) * sc.clientHeight * 0.85, behavior: "smooth" });
    }
  });

  /* ------------------------------------------------------------------ *
   * 启动
   * ------------------------------------------------------------------ */

  const STATIC_HOST = /(^|\.)github\.io$/i.test(location.hostname) || location.protocol === "file:";

  function init() {
    try {
      if (STATIC_HOST) document.body.classList.add("is-static-host");
      const state = XY.bootStore();
      let loadedMine = 0;
      let loadedCourses = 0;
      const mine = window.XY && window.XY.myData;
      if (mine && Number(state.settings.myDataVersion) !== Number(mine.version)) {
        const allDemo = state.tasks.every((t) => t.demo);
        if (allDemo) {
          loadedMine = XY.store.applyMyData(mine);
          state.settings.view = "week";
          state.settings.anchor = U.todayStr();
          state.settings.myDataVersion = Number(mine.version) || 1;
          XY.store.save();
        } else if (Number(state.settings.myDataVersion) === 1 && Array.isArray(mine.courses)) {
          const existing = new Set(state.tasks.map((t) => t.id));
          const additions = mine.courses
            .filter((course) => course && course.id && !existing.has(course.id))
            .map((course) => XY.model.normalizeTask(course));
          if (additions.length) {
            state.tasks.push(...additions);
            loadedCourses = additions.length;
            state.settings.hiddenTypes = state.settings.hiddenTypes.filter((id) => id !== "course" && id !== "sport");
          }
          state.settings.myDataVersion = Number(mine.version) || 1;
          XY.store.save();
        }
      }
      const needsTypeMigration = Number(state.settings.typeSchemaVersion) < 3 ||
        state.types.some((t) => ["homework", "study", "sport", "life", "interest", "other"].includes(t.id));
      let migratedTypes = 0;
      if (needsTypeMigration) migratedTypes = XY.store.migrateTaskTypes();
      // 每台设备有自己的默认视图：手机三日，iPad / 电脑周视图。
      const defaultView = window.matchMedia && window.matchMedia("(max-width: 600px)").matches ? "3day" : "week";
      state.settings.view = defaultView;
      XY.store.save({ sync: false });
      app.view = defaultView;
      app.anchor = U.parseYMD(state.settings.anchor) || U.today();
      app.refresh();
      if (!STATIC_HOST && XY.sync) XY.sync.init();
      if (!STATIC_HOST && XY.wps) XY.wps.init();
      if (XY.cloud) XY.cloud.init();
      if (migratedTypes) {
        setTimeout(() => { if (window.XY.dialogs) XY.dialogs.toast(`已按新的 8 类任务重新识别 ${migratedTypes} 条日程`); }, 1600);
      }
      if (loadedMine) {
        setTimeout(() => { if (window.XY.dialogs) XY.dialogs.toast(`已载入你的 ${loadedMine} 条日程`); }, 750);
      }
      if (loadedCourses) {
        setTimeout(() => { if (window.XY.dialogs) XY.dialogs.toast(`已把你的 ${loadedCourses} 门课程加入课表`); }, 1200);
      }
      if (loadedMine || loadedCourses) {
        setTimeout(() => {
          if (window.XY.dialogs) XY.dialogs.toast("提示：右键单击或长按空白处新建任务；单击任务快速改，双击详细编辑");
        }, 3400);
      }

      if (boot) {
        requestAnimationFrame(() => boot.classList.add("is-gone"));
        setTimeout(() => boot && boot.remove(), 500);
      }

      setInterval(() => {
        XY.calendar.updateNow(viewRoot);
        if (U.todayStr() !== app.todayKey) {
          app.todayKey = U.todayStr();
          app.refresh();
        }
      }, 30000);
      app.todayKey = U.todayStr();

      if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
        navigator.serviceWorker.register("./sw.js").catch(() => {});
      }
    } catch (err) {
      console.error(err);
      if (boot) {
        boot.innerHTML = `<div style="max-width:460px;padding:24px;text-align:center;line-height:1.8">
          <div style="font-size:15px;font-weight:700;color:#f4f0e6;margin-bottom:8px">计划桌没能打开</div>
          <div style="font-size:11px;color:rgba(244,240,230,.6)">${E(err.message || String(err))}</div>
          <div style="font-size:10px;color:rgba(244,240,230,.4);margin-top:14px">请使用「启动小阳计划桌.bat」打开，或刷新页面重试。</div>
        </div>`;
      }
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
