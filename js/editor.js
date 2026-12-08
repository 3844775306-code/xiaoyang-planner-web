/* 小阳计划桌 · 任务编辑抽屉 */
(function () {
  "use strict";

  const XY = (window.XY = window.XY || {});
  const U = XY.util;
  const M = XY.model;
  const E = U.escapeHTML;

  let layer = null;
  let drawer = null;
  let draft = null;
  let isNew = true;
  let imageCache = new Map();
  let newImageIds = new Set();
  let removedImageIds = new Set();
  let lastFocus = null;
  let uploading = 0;
  let isClosing = false;
  let typeTouched = false;
  let dirty = false;

  function icon(name) { return `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`; }

  function currentType() { return XY.store.typeById(draft.typeId); }

  function clone(obj) { return JSON.parse(JSON.stringify(obj)); }

  /* ------------------------------------------------------------------ *
   * 打开 / 关闭
   * ------------------------------------------------------------------ */

  function open(opts) {
    opts = opts || {};
    if (layer) close(true);
    lastFocus = document.activeElement;
    isNew = !opts.taskId;
    typeTouched = !isNew;
    if (opts.taskId) {
      const task = XY.store.taskById(opts.taskId);
      if (!task) return;
      draft = clone(task);
    } else {
      const dateStr = opts.date || U.todayStr();
      const dateObj = U.parseYMD(dateStr) || U.today();
      let startMin = opts.startMin;
      if (startMin == null) {
        const now = new Date();
        const isToday = dateStr === U.todayStr();
        startMin = isToday ? Math.ceil((now.getHours() * 60 + now.getMinutes()) / 30) * 30 : 9 * 60;
      }
      startMin = U.clamp(startMin, 0, 23 * 60 + 30);
      let endMin = opts.endMin;
      if (endMin == null || endMin <= startMin) endMin = startMin + 60;
      endMin = U.clamp(endMin, startMin + 5, 23 * 60 + 59);
      draft = M.normalizeTask({
        id: U.uid("t"),
        title: "",
        typeId: "growth",
        mode: opts.mode || "once",
        date: dateStr,
        start: U.minToHM(startMin),
        end: U.minToHM(endMin),
        endDate: U.ymd(U.addDays(dateObj, 112)),
        repeat: { freq: "weekly", weekdays: [U.dow(dateObj)] },
      });
    }
    draft.mode = draft.mode === "long" ? "long" : "once";
    if (draft.mode === "long" && (!draft.repeat.weekdays || !draft.repeat.weekdays.length)) {
      draft.repeat.weekdays = [U.dow(U.parseYMD(draft.date) || U.today())];
    }
    imageCache = new Map();
    newImageIds = new Set();
    removedImageIds = new Set();
    uploading = 0;
    isClosing = false;
    dirty = false;

    render();
    document.body.style.overflow = "hidden";
    loadImages();
    setTimeout(() => {
      const title = layer && layer.querySelector("#fTitle");
      if (title) title.focus();
    }, 80);
  }

  function close(silent) {
    if (!layer || isClosing) return;
    isClosing = true;
    if (!silent) {
      newImageIds.forEach((id) => { XY.images.remove(id).catch(() => {}); });
    }
    layer.classList.remove("is-open");
    document.body.style.overflow = "";
    const node = layer;
    setTimeout(() => {
      if (node.parentNode) node.parentNode.removeChild(node);
      if (layer === node) { layer = null; drawer = null; draft = null; }
    }, 280);
    if (lastFocus && lastFocus.focus) setTimeout(() => lastFocus.focus(), 60);
  }

  async function requestClose() {
    if (!layer || isClosing) return;
    if (!dirty) { close(); return; }
    const action = await XY.dialogs.askSaveChanges({
      message: isNew ? "这个新任务还没保存，要保存后再关闭吗？" : "任务有未保存的修改，要保存后再关闭吗？",
    });
    if (action === "discard") { close(); return; }
    if (action === "save") save();
  }

  /* ------------------------------------------------------------------ *
   * 渲染
   * ------------------------------------------------------------------ */

  function subtitle() {
    if (draft.mode === "long") return "长期坚持 · 按规则重复";
    const d = U.parseYMD(draft.date);
    return `单次任务 · ${d ? U.cnDate(d) + " " + U.cnWeekday(d) : ""}`;
  }

  function typeChipsHTML() {
    const chips = XY.store.state.types.map((t) => {
      const active = t.id === draft.typeId;
      return `<button type="button" class="type-chip ${active ? "is-active" : ""}" style="--c:${t.color}" data-act="pick-type" data-type="${E(t.id)}" aria-pressed="${active}">
        <span class="dot"></span>${E(t.name)}
      </button>`;
    }).join("");
    return `${chips}<button type="button" class="type-chip is-add" data-act="manage-types" title="新建、改名、换色或删除类型">＋ 新类型</button>`;
  }

  function refreshTypeChips() {
    if (!layer) return;
    const exists = XY.store.state.types.some((t) => t.id === draft.typeId);
    if (!exists) draft.typeId = (XY.store.state.types[0] || { id: "growth" }).id;
    const chips = layer.querySelector("#typeChips");
    if (chips) chips.innerHTML = typeChipsHTML();
    const type = currentType();
    if (type && drawer) drawer.style.setProperty("--accent", type.color);
  }

  function showTypeHint(text) {
    if (!layer) return;
    const hint = layer.querySelector("#typeHint");
    if (hint) hint.textContent = text;
  }

  function detectType(manual) {
    if (!layer || !draft) return;
    const title = (layer.querySelector("#fTitle") || {}).value || draft.title || "";
    const notes = (layer.querySelector("#fNotes") || {}).value || draft.notes || "";
    const location = (layer.querySelector("#fLocation") || {}).value || draft.location || "";
    const predicted = XY.classifyTask(title, notes, location);
    const type = XY.store.typeById(predicted);
    draft.typeId = predicted;
    refreshTypeChips();
    if (manual) typeTouched = true;
    if (type) showTypeHint(`已识别为「${type.name}」；也可以点上面的类型手动改。`);
  }

  function weekdayChipsHTML() {
    const active = new Set(draft.repeat.weekdays || []);
    return ["一", "二", "三", "四", "五", "六", "日"].map((w, i) => {
      const wd = i + 1;
      return `<button type="button" class="wd-chip ${active.has(wd) ? "is-active" : ""}" data-act="toggle-weekday" data-wd="${wd}" aria-pressed="${active.has(wd)}">周${w}</button>`;
    }).join("");
  }

  function subtasksHTML() {
    if (!draft.subtasks.length) {
      return `<div class="agenda-empty" style="padding:6px 2px;color:var(--ink-4);font-size:11px">还没有子任务。把大事拆成几步，勾掉的时候会很爽。</div>`;
    }
    return draft.subtasks.map((s) => `<div class="sub-item ${s.done ? "is-done" : ""}" data-sub-id="${E(s.id)}">
      <span class="sub-drag" data-sub-drag="${E(s.id)}" title="拖到日历移出为独立任务">${icon("grip")}</span>
      <button type="button" class="sub-check ${s.done ? "is-done" : ""}" data-act="toggle-sub" data-id="${E(s.id)}" aria-label="${s.done ? "标记未完成" : "标记完成"}">${icon("check")}</button>
      <input class="sub-text" data-sub-text="${E(s.id)}" value="${E(s.text)}" maxlength="120" aria-label="子任务内容">
      <button type="button" class="sub-del" data-act="delete-sub" data-id="${E(s.id)}" aria-label="删除子任务">${icon("close")}</button>
    </div>`).join("");
  }

  function imagesHTML() {
    const thumbs = draft.imageIds.map((id) => {
      const src = imageCache.get(id);
      return `<div class="thumb">
        ${src ? `<img src="${src}" alt="任务图片" data-act="preview-image" data-id="${id}">` : `<span style="display:flex;height:100%;align-items:center;justify-content:center;font-size:10px;color:var(--ink-4)">载入中…</span>`}
        <button type="button" class="thumb-del" data-act="remove-image" data-id="${id}" aria-label="移除图片">${icon("close")}</button>
      </div>`;
    }).join("");
    const add = `<button type="button" class="image-add" data-act="pick-image" aria-label="添加图片">${icon("image")}<span>${uploading ? "添加中…" : "添加图片"}</span></button>`;
    return thumbs + add;
  }

  function weeksHint() {
    const anchor = U.parseYMD(draft.repeat && draft.repeat.weekAnchor) || U.parseYMD(draft.date);
    if (!anchor) return "留空表示每周都出现。";
    const start = U.parseYMD(draft.date);
    if (start && U.ymd(anchor) === U.ymd(start)) {
      return `周次从开始日期所在周起算（第 1 周 = ${U.cnDate(anchor)} 那一周）。`;
    }
    return `周次按学期周次填写：第 1 周 = ${U.cnDate(anchor)} 所在周。`;
  }

  function render() {
    const type = currentType();
    const accent = type ? type.color : "#E7A23B";
    const endMin = U.hmToMin(draft.end) <= U.hmToMin(draft.start) ? Math.min(24 * 60, U.hmToMin(draft.start) + 60) : U.hmToMin(draft.end);
    const freq = draft.repeat.freq || "weekly";
    const weeksVal = M.weeksText(draft.repeat.weekNumbers || []);
    const isLong = draft.mode === "long";

    const html = `<div class="drawer-layer" role="presentation">
      <div class="drawer-scrim" data-act="close-drawer"></div>
      <aside class="drawer" role="dialog" aria-modal="true" aria-labelledby="drawerTitle" style="--accent:${accent}">
        <div class="drawer-head">
          <div>
            <div class="drawer-eyebrow">${isNew ? "NEW TASK · 新任务" : "EDIT TASK · 编辑任务"}</div>
            <h2 class="drawer-title" id="drawerTitle">${subtitle()}</h2>
          </div>
          <div class="drawer-head-actions">
            <button type="button" class="drawer-close" data-act="close-drawer" aria-label="关闭">${icon("close")}</button>
          </div>
        </div>
        <div class="drawer-body" id="drawerBody">
          <div class="field">
            <label class="field-label" for="fTitle">任务标题</label>
            <input id="fTitle" class="input input-title" value="${E(draft.title)}" placeholder="要做什么？" maxlength="80" autocomplete="off" spellcheck="false">
          </div>

          <div class="field">
            <span class="field-label type-label">任务类型 <span class="optional">决定任务块颜色</span>
              <button type="button" class="type-detect" data-act="detect-type" title="按标题、地点、备注重新识别">智能识别</button>
            </span>
            <div class="type-chips" id="typeChips">${typeChipsHTML()}</div>
            <p class="field-hint" id="typeHint">${isNew ? "输入标题后会按关键词自动识别，也可以手动选。" : "点“智能识别”按当前标题重新判断。"}</p>
            <button type="button" class="type-manage" data-act="manage-types">重命名 / 换色 / 删除类型</button>
          </div>

          <div class="field">
            <span class="field-label">任务属性</span>
            <div class="seg" id="modeSeg">
              <button type="button" class="seg-btn ${!isLong ? "is-active" : ""}" data-act="set-mode" data-mode="once" aria-pressed="${!isLong}">单次任务</button>
              <button type="button" class="seg-btn ${isLong ? "is-active" : ""}" data-act="set-mode" data-mode="long" aria-pressed="${isLong}">长期坚持</button>
            </div>
            <p class="field-hint" id="modeHint">${isLong ? "按下面的重复规则持续出现，每次可以单独打勾。" : "只在选定的这一天出现。"}</p>
          </div>

          <div class="field-row">
            <div class="field">
              <label class="field-label" for="fDate" id="dateLabel">${isLong ? "开始日期" : "日期"}</label>
              <input type="date" id="fDate" class="input" value="${E(draft.date)}">
            </div>
            <div class="field long-only ${isLong ? "" : "is-hidden"}" id="endDateField">
              <label class="field-label" for="fEndDate">结束日期</label>
              <input type="date" id="fEndDate" class="input" min="${E(draft.date)}" value="${E(draft.endDate || U.ymd(U.addDays(U.parseYMD(draft.date) || U.today(), 112)))}">
            </div>
          </div>

          <div class="field-row">
            <div class="field">
              <label class="field-label" for="fStart">开始时间</label>
              <input type="time" id="fStart" class="input" step="300" value="${E(draft.start)}">
            </div>
            <div class="field">
              <label class="field-label" for="fEnd">结束时间</label>
              <input type="time" id="fEnd" class="input" step="300" value="${E(U.minToHM(endMin))}">
            </div>
          </div>

          <div class="field long-only ${isLong ? "" : "is-hidden"}" id="repeatField">
            <label class="field-label" for="fFreq">重复频率</label>
            <select id="fFreq" class="select">
              <option value="weekly" ${freq === "weekly" ? "selected" : ""}>每周（适合课程、例会）</option>
              <option value="daily" ${freq === "daily" ? "selected" : ""}>每天（适合习惯打卡）</option>
              <option value="monthly" ${freq === "monthly" ? "selected" : ""}>每月</option>
            </select>
            <div id="weeklyBlock" class="${freq === "weekly" ? "" : "is-hidden"}">
              <div class="field" style="margin-top:6px">
                <span class="field-label">重复在周几</span>
                <div class="weekday-chips" id="weekdayChips">${weekdayChipsHTML()}</div>
              </div>
              <div class="field" style="margin-top:12px">
                <label class="field-label" for="fWeeks">限定周次 <span class="optional">可选</span></label>
                <input id="fWeeks" class="input" value="${E(weeksVal)}" placeholder="如 1-16，或 1,3,5；留空为每周">
                <p class="field-hint" id="weekHint">${weeksHint()}</p>
              </div>
            </div>
          </div>

          <div class="field">
            <label class="field-label" for="fLocation">地点 <span class="optional">显示在任务块上</span></label>
            <input id="fLocation" class="input" value="${E(draft.location)}" placeholder="教室、图书馆、线上会议…" maxlength="80">
          </div>

          <div class="field">
            <label class="field-label" for="fNotes">备注</label>
            <textarea id="fNotes" class="textarea" placeholder="要带的东西、老师的要求、下次课的内容…" maxlength="2000">${E(draft.notes)}</textarea>
          </div>

          <div class="field">
            <span class="field-label">子任务 <span class="optional">把大任务拆小</span></span>
            <div class="sub-group" id="subList">${subtasksHTML()}</div>
            <div class="sub-add">
              <input id="subInput" class="input" placeholder="添加一项子任务，回车确认" maxlength="120" autocomplete="off">
              <button type="button" class="btn btn-quiet" data-act="add-sub">添加</button>
            </div>
          </div>

          <div class="field">
            <span class="field-label">图片 <span class="optional">可粘贴、拖入</span></span>
            <div class="image-grid" id="imageGrid">${imagesHTML()}</div>
            <p class="image-hint">图片会压缩后保存在本机，不会上传到网络。点击图片可放大查看。</p>
            <input type="file" id="fImageInput" accept="image/*" multiple hidden>
          </div>

          <div class="form-error" id="formError"></div>
        </div>
        <div class="drawer-foot">
          ${isNew ? "" : `<button type="button" class="btn btn-danger" data-act="delete-task">${icon("trash")}删除</button>`}
          <span class="spacer"></span>
          <span class="save-hint">Enter 保存 · Shift+↵ 换行</span>
          <button type="button" class="btn btn-quiet" data-act="close-drawer">取消</button>
          <button type="button" class="btn btn-primary" data-act="save-task">保存任务</button>
        </div>
      </aside>
    </div>`;

    const host = document.getElementById("drawerRoot");
    host.innerHTML = html;
    layer = host.querySelector(".drawer-layer");
    drawer = host.querySelector(".drawer");
    layer.addEventListener("input", () => { dirty = true; });
    layer.addEventListener("change", () => { dirty = true; });
    layer.addEventListener("pointerdown", (e) => {
      const handle = e.target.closest("[data-sub-drag]");
      if (!handle) return;
      e.preventDefault();
      e.stopPropagation();
      if (isNew || dirty) {
        XY.dialogs.toast("先把任务保存一下，再把子任务拖到日历");
        return;
      }
      const subId = handle.getAttribute("data-sub-drag");
      const task = XY.store.taskById(draft.id);
      if (!task) return;
      layer.classList.add("is-drag-hidden");
      const started = window.APP && APP.beginSubtaskDrag
        ? APP.beginSubtaskDrag(draft.id, draft.date, subId, e.clientX, e.clientY, () => {
          layer.classList.remove("is-drag-hidden");
          close(true);
        })
        : false;
      if (!started) {
        layer.classList.remove("is-drag-hidden");
        XY.dialogs.toast("没有找到这个子任务，请刷新后再试");
      }
    }, true);
    bind();
    requestAnimationFrame(() => layer && layer.classList.add("is-open"));
  }

  /* ------------------------------------------------------------------ *
   * 图片
   * ------------------------------------------------------------------ */

  async function loadImages() {
    const ids = draft.imageIds.slice();
    for (const id of ids) {
      if (imageCache.has(id)) continue;
      try {
        const data = await XY.images.get(id);
        if (data) imageCache.set(id, data);
      } catch (err) {
        console.warn("图片读取失败", id, err);
      }
    }
    if (layer) {
      const grid = layer.querySelector("#imageGrid");
      if (grid) grid.innerHTML = imagesHTML();
    }
  }

  async function addFiles(files) {
    const list = Array.from(files || []).filter((f) => /^image\//.test(f.type || ""));
    if (!list.length) return;
    uploading += list.length;
    const grid = layer && layer.querySelector("#imageGrid");
    if (grid) grid.innerHTML = imagesHTML();
    for (const file of list) {
      try {
        const { id, dataUrl } = await XY.images.saveFile(file);
        imageCache.set(id, dataUrl);
        draft.imageIds.push(id);
        newImageIds.add(id);
      } catch (err) {
        XY.dialogs.toast(err.message || "图片添加失败");
      } finally {
        uploading = Math.max(0, uploading - 1);
        if (layer) {
          const g = layer.querySelector("#imageGrid");
          if (g) g.innerHTML = imagesHTML();
        }
      }
    }
  }

  function previewImage(id) {
    const src = imageCache.get(id);
    if (src) XY.dialogs.lightbox(src);
  }

  /* ------------------------------------------------------------------ *
   * 子任务
   * ------------------------------------------------------------------ */

  function syncSubtaskTexts() {
    if (!layer) return;
    layer.querySelectorAll("[data-sub-text]").forEach((input) => {
      const sub = draft.subtasks.find((s) => s.id === input.getAttribute("data-sub-text"));
      if (sub) sub.text = input.value;
    });
  }

  function renderSubtasks() {
    if (!layer) return;
    syncSubtaskTexts();
    const list = layer.querySelector("#subList");
    if (list) list.innerHTML = subtasksHTML();
  }

  function addSubtask() {
    if (!layer) return;
    const input = layer.querySelector("#subInput");
    const text = (input.value || "").trim();
    if (!text) { input.focus(); return; }
    syncSubtaskTexts();
    draft.subtasks.push({ id: U.uid("s"), text, done: false });
    input.value = "";
    renderSubtasks();
    input.focus();
  }

  /* ------------------------------------------------------------------ *
   * 交互
   * ------------------------------------------------------------------ */

  function setMode(mode) {
    if (!layer) return;
    draft.mode = mode;
    layer.querySelectorAll("[data-act='set-mode']").forEach((b) => {
      const active = b.getAttribute("data-mode") === mode;
      b.classList.toggle("is-active", active);
      b.setAttribute("aria-pressed", active);
    });
    const isLong = mode === "long";
    layer.querySelectorAll(".long-only").forEach((el) => el.classList.toggle("is-hidden", !isLong));
    const label = layer.querySelector("#dateLabel");
    if (label) label.textContent = isLong ? "开始日期" : "日期";
    const hint = layer.querySelector("#modeHint");
    if (hint) hint.textContent = isLong ? "按下面的重复规则持续出现，每次可以单独打勾。" : "只在选定的这一天出现。";
    const title = layer.querySelector("#drawerTitle");
    if (title) title.textContent = subtitle();
    if (isLong) {
      if (!draft.endDate) {
        const end = layer.querySelector("#fEndDate");
        if (end && !end.value) {
          const d = U.parseYMD(draft.date) || U.today();
          end.value = U.ymd(U.addDays(d, 112));
        }
      }
      if (!draft.repeat.weekdays || !draft.repeat.weekdays.length) {
        const d = U.parseYMD(draft.date) || U.today();
        draft.repeat.weekdays = [U.dow(d)];
        const chips = layer.querySelector("#weekdayChips");
        if (chips) chips.innerHTML = weekdayChipsHTML();
      }
    }
  }

  function bind() {
    if (!layer) return;
    const body = layer.querySelector("#drawerBody");
    const title = layer.querySelector("#fTitle");
    const date = layer.querySelector("#fDate");
    const endDate = layer.querySelector("#fEndDate");
    const start = layer.querySelector("#fStart");
    const end = layer.querySelector("#fEnd");
    const freq = layer.querySelector("#fFreq");
    const weeks = layer.querySelector("#fWeeks");
    const imageInput = layer.querySelector("#fImageInput");

    const autoDetect = U.debounce(() => {
      if (!layer || typeTouched) return;
      const value = (title.value || "").trim();
      if (value.length < 2) return;
      detectType(false);
    }, 280);
    title.addEventListener("input", () => {
      draft.title = title.value;
      autoDetect();
    });

    date.addEventListener("change", () => {
      if (!date.value) return;
      draft.date = date.value;
      const d = U.parseYMD(draft.date) || U.today();
      if (draft.mode === "long" && endDate) {
        endDate.min = draft.date;
        if (!endDate.value || endDate.value < draft.date) {
          endDate.value = U.ymd(U.addDays(d, 112));
          draft.endDate = endDate.value;
        }
      }
      const hint = layer.querySelector("#weekHint");
      if (hint) hint.textContent = weeksHint();
      const titleEl = layer.querySelector("#drawerTitle");
      if (titleEl) titleEl.textContent = subtitle();
    });

    if (endDate) {
      endDate.addEventListener("change", () => { draft.endDate = endDate.value; });
    }

    start.addEventListener("change", () => {
      draft.start = start.value || "09:00";
      if (U.hmToMin(end.value || draft.end) <= U.hmToMin(draft.start)) {
        draft.end = U.minToHM(Math.min(23 * 60 + 59, U.hmToMin(draft.start) + 60));
        end.value = draft.end;
      }
    });
    end.addEventListener("change", () => { draft.end = end.value || draft.end; });

    if (freq) {
      freq.addEventListener("change", () => {
        draft.repeat.freq = freq.value;
        const block = layer.querySelector("#weeklyBlock");
        if (block) block.classList.toggle("is-hidden", freq.value !== "weekly");
      });
    }
    if (weeks) {
      weeks.addEventListener("input", () => {
        draft.repeat.weekNumbers = M.parseWeeksText(weeks.value);
      });
    }

    const subInput = layer.querySelector("#subInput");
    if (subInput) {
      subInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); addSubtask(); }
      });
    }

    body.addEventListener("paste", (e) => {
      const items = e.clipboardData && e.clipboardData.items;
      if (!items) return;
      const files = [];
      for (const item of items) {
        if (item.kind === "file" && /^image\//.test(item.type)) {
          const f = item.getAsFile();
          if (f) files.push(f);
        }
      }
      if (files.length) {
        e.preventDefault();
        addFiles(files);
      }
    });

    const grid = layer.querySelector("#imageGrid");
    if (grid) {
      grid.addEventListener("dragover", (e) => {
        e.preventDefault();
        grid.style.outline = "2px dashed var(--sun-deep)";
        grid.style.outlineOffset = "3px";
      });
      grid.addEventListener("dragleave", () => {
        grid.style.outline = "";
        grid.style.outlineOffset = "";
      });
      grid.addEventListener("drop", (e) => {
        e.preventDefault();
        grid.style.outline = "";
        grid.style.outlineOffset = "";
        if (e.dataTransfer && e.dataTransfer.files) addFiles(e.dataTransfer.files);
      });
    }
    if (imageInput) {
      imageInput.addEventListener("change", () => {
        addFiles(imageInput.files);
        imageInput.value = "";
      });
    }

    layer.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        save();
        return;
      }
      if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
        if (e.target.tagName === "BUTTON" || e.target.id === "subInput") return;
        e.preventDefault();
        save();
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        requestClose();
      }
    });
  }

  /* ------------------------------------------------------------------ *
   * 保存
   * ------------------------------------------------------------------ */

  function showError(msg) {
    const el = layer && layer.querySelector("#formError");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("is-show");
    el.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  function save() {
    if (!layer || !draft) return;
    if (uploading > 0) {
      XY.dialogs.toast("图片还在处理，稍等一下再保存");
      return;
    }
    const title = (layer.querySelector("#fTitle").value || "").trim();
    if (!title) {
      showError("先给任务起个名字吧。");
      layer.querySelector("#fTitle").focus();
      return;
    }
    const dateVal = layer.querySelector("#fDate").value;
    if (!U.parseYMD(dateVal)) { showError("日期格式不对，请重新选择。"); return; }
    const startVal = layer.querySelector("#fStart").value || "09:00";
    const endVal = layer.querySelector("#fEnd").value || "10:00";
    if (U.hmToMin(endVal) <= U.hmToMin(startVal)) {
      showError("结束时间需要晚于开始时间。");
      layer.querySelector("#fEnd").focus();
      return;
    }

    syncSubtaskTexts();
    const subtasks = draft.subtasks
      .map((s) => {
        const out = { id: s.id, text: (s.text || "").trim(), done: !!s.done };
        if (s.origin) out.origin = s.origin;
        return out;
      })
      .filter((s) => s.text);
    const imageIds = draft.imageIds.slice();
    const location = (layer.querySelector("#fLocation").value || "").trim();
    const notes = (layer.querySelector("#fNotes").value || "").trim();

    const task = clone(draft);
    task.title = title;
    task.date = dateVal;
    task.start = startVal;
    task.end = endVal;
    task.location = location;
    task.notes = notes;
    task.subtasks = subtasks;
    task.imageIds = imageIds;

    if (task.mode === "long") {
      const endDateVal = layer.querySelector("#fEndDate").value;
      if (!U.parseYMD(endDateVal)) { showError("长期任务需要一个结束日期。"); return; }
      if (endDateVal < dateVal) { showError("结束日期不能早于开始日期。"); return; }

      const freq = layer.querySelector("#fFreq").value;
      const weekdays = [...layer.querySelectorAll(".wd-chip.is-active")].map((b) => +b.getAttribute("data-wd"));
      const weeksTextVal = (layer.querySelector("#fWeeks").value || "").trim();
      const weekNumbers = M.parseWeeksText(weeksTextVal);
      if (freq === "weekly" && weeksTextVal && !weekNumbers.length) {
        showError("周次格式看不太懂，试试“1-16”或“1,3,5”。");
        layer.querySelector("#fWeeks").focus();
        return;
      }
      if (freq === "weekly" && !weekdays.length) {
        showError("至少选择一天重复。");
        return;
      }

      task.endDate = endDateVal;
      task.repeat = {
        freq,
        weekdays: freq === "weekly" ? weekdays.sort((a, b) => a - b) : [],
        weekNumbers: freq === "weekly" ? weekNumbers : [],
        interval: 1,
      };
      if (freq === "weekly" && weekNumbers.length) {
        const existingAnchor = draft.repeat && U.parseYMD(draft.repeat.weekAnchor);
        task.repeat.weekAnchor = U.ymd(existingAnchor || U.parseYMD(dateVal) || U.today());
      }
      if (draft.repeat && Array.isArray(draft.repeat.skipDates) && draft.repeat.skipDates.length) {
        task.repeat.skipDates = draft.repeat.skipDates.slice();
      }
    } else {
      task.endDate = "";
      task.repeat = { freq: "weekly", weekdays: [] };
    }

    task.demo = draft.demo;
    task.title = title;
    task.updatedAt = new Date().toISOString();

    const saved = XY.store.upsertTask(task);
    removedImageIds.forEach((id) => { XY.images.remove(id).catch(() => {}); });
    draft = saved;
    isClosing = true;
    layer.classList.remove("is-open");
    document.body.style.overflow = "";
    const node = layer;
    setTimeout(() => {
      if (node.parentNode) node.parentNode.removeChild(node);
      if (layer === node) { layer = null; drawer = null; draft = null; }
    }, 280);
    XY.dialogs.toast(isNew ? "任务已加入计划桌" : "修改已保存");
    if (window.APP && APP.refresh) APP.refresh();
  }

  async function removeTask() {
    if (!layer || isNew) return;
    const task = XY.store.taskById(draft.id);
    if (!task) return;
    const longMsg = task.mode === "long" ? "这是长期任务，所有日期的安排都会一起删除。" : "删除后不可恢复。";
    const ok = await XY.dialogs.confirm({
      title: "删除这个任务？",
      message: `<b>${E(task.title)}</b><br>${longMsg}`,
      confirmText: "删除",
      danger: true,
    });
    if (!ok) return;
    XY.store.deleteTask(task.id);
    (task.imageIds || []).forEach((id) => { XY.images.remove(id).catch(() => {}); });
    newImageIds.clear();
    close(true);
    XY.dialogs.toast("已删除");
    if (window.APP && APP.refresh) APP.refresh();
  }

  /* ------------------------------------------------------------------ *
   * 事件委托
   * ------------------------------------------------------------------ */

  document.addEventListener("click", (e) => {
    if (!layer) return;
    const target = e.target.closest("[data-act]");
    if (!target || !layer.contains(target)) return;
    const act = target.getAttribute("data-act");
    if (act === "close-drawer") { requestClose(); return; }
    if (act === "save-task") { e.preventDefault(); save(); return; }
    if (act !== "delete-task") dirty = true;
    if (act === "delete-task") { e.preventDefault(); removeTask(); return; }
    if (act === "pick-type") {
      draft.typeId = target.getAttribute("data-type");
      typeTouched = true;
      refreshTypeChips();
      const picked = currentType();
      if (picked) showTypeHint(`已手动选择「${picked.name}」；自动识别不会覆盖你的选择。`);
      return;
    }
    if (act === "detect-type") {
      detectType(true);
      return;
    }
    if (act === "manage-types") {
      XY.dialogs.openTypeManager((newTypeId) => {
        if (newTypeId) {
          draft.typeId = newTypeId;
          typeTouched = true;
        }
        refreshTypeChips();
      });
      return;
    }
    if (act === "set-mode") { setMode(target.getAttribute("data-mode")); return; }
    if (act === "toggle-weekday") {
      const wd = +target.getAttribute("data-wd");
      const set = new Set(draft.repeat.weekdays || []);
      if (set.has(wd)) set.delete(wd); else set.add(wd);
      draft.repeat.weekdays = [...set].sort((a, b) => a - b);
      target.classList.toggle("is-active", set.has(wd));
      target.setAttribute("aria-pressed", set.has(wd));
      return;
    }
    if (act === "add-sub") { e.preventDefault(); addSubtask(); return; }
    if (act === "toggle-sub") {
      const id = target.getAttribute("data-id");
      const sub = draft.subtasks.find((s) => s.id === id);
      if (sub) { syncSubtaskTexts(); sub.done = !sub.done; renderSubtasks(); }
      return;
    }
    if (act === "delete-sub") {
      const id = target.getAttribute("data-id");
      syncSubtaskTexts();
      draft.subtasks = draft.subtasks.filter((s) => s.id !== id);
      renderSubtasks();
      return;
    }
    if (act === "pick-image") {
      const input = layer.querySelector("#fImageInput");
      if (input) input.click();
      return;
    }
    if (act === "remove-image") {
      const id = target.getAttribute("data-id");
      draft.imageIds = draft.imageIds.filter((x) => x !== id);
      if (newImageIds.has(id)) {
        newImageIds.delete(id);
        XY.images.remove(id).catch(() => {});
      } else {
        removedImageIds.add(id);
      }
      imageCache.delete(id);
      layer.querySelector("#imageGrid").innerHTML = imagesHTML();
      return;
    }
    if (act === "preview-image") {
      previewImage(target.getAttribute("data-id"));
    }
  });

  XY.editor = {
    open,
    close,
    isOpen() { return !!layer; },
  };
})();
