/* 小阳计划桌 · 视图渲染（日 / 三日 / 周 / 月 + 侧栏） */
(function () {
  "use strict";

  const XY = (window.XY = window.XY || {});
  const U = XY.util;
  const M = XY.model;
  const E = U.escapeHTML;

  let lastKey = null;
  let lastScroll = 0;

  function sunSVG(cls) {
    return `<svg class="${cls || ""}" viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <circle cx="24" cy="24" r="7.4" fill="currentColor"/>
      <g class="rays" stroke="currentColor" stroke-width="2.4" stroke-linecap="round">
        <path d="M24 3.5v6M24 38.5v6M3.5 24h6M38.5 24h6M9.4 9.4l4.3 4.3M34.3 34.3l4.3 4.3M9.4 38.6l4.3-4.3M34.3 13.7l4.3-4.3"/>
      </g>
    </svg>`;
  }

  function icon(name, cls) {
    return `<svg class="icon ${cls || ""}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
  }

  function layoutEvents(events) {
    const sorted = events.slice().sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);
    const groups = [];
    let cluster = [];
    let clusterEnd = -1;
    sorted.forEach((e) => {
      if (!cluster.length || e.startMin < clusterEnd) {
        cluster.push(e);
        clusterEnd = Math.max(clusterEnd, e.endMin);
      } else {
        groups.push(cluster);
        cluster = [e];
        clusterEnd = e.endMin;
      }
    });
    if (cluster.length) groups.push(cluster);

    groups.forEach((group) => {
      const columns = [];
      group.forEach((e) => {
        let col = columns.findIndex((end) => end <= e.startMin);
        if (col === -1) {
          col = columns.length;
          columns.push(e.endMin);
        } else {
          columns[col] = e.endMin;
        }
        e._col = col;
      });
      const n = columns.length;
      group.forEach((e) => { e._cols = n; });
    });
    return sorted;
  }

  function eventHTML(occ) {
    const task = occ.task;
    const top = (occ.startMin / 1440) * 100;
    const height = Math.max(((occ.endMin - occ.startMin) / 1440) * 100, 1.3);
    const width = 100 / (occ._cols || 1);
    const left = (occ._col || 0) * width;
    const duration = occ.endMin - occ.startMin;
    const short = duration < 45 || height < 3.2;
    const subtasks = Array.isArray(occ.subtasks) ? occ.subtasks : [];
    const subDone = subtasks.filter((s) => s.done).length;
    const images = Array.isArray(task.imageIds) ? task.imageIds : [];
    const timeText = `${U.clock(occ.startMin)}–${U.clock(occ.endMin)}`;
    const title = E(occ.title || "未命名任务");
    const label = `${occ.title} ${timeText}${occ.location ? " " + occ.location : ""} · 单击快速修改，双击详细编辑${task.mode === "long" ? "；拖动只调整这一次" : ""}`;
    const style = `--c:${occ.color};top:${top.toFixed(4)}%;height:${height.toFixed(4)}%;left:calc(${left.toFixed(3)}% + 2px);width:calc(${width.toFixed(3)}% - 4px);`;
    const hasDetail = duration >= 60 || (subtasks.length && duration >= 45);
    const subList = subtasks.length
      ? `<div class="event-subs">${subtasks.map((s) => `<button type="button" class="event-sub ${s.done ? "is-done" : ""}" data-act="toggle-subtask" data-id="${E(task.id)}" data-date="${occ.date}" data-sub-id="${E(s.id)}" title="点击切换子任务">
          <span class="event-sub-box">${s.done ? icon("check") : ""}</span><span class="event-sub-text">${E(s.text)}</span>
        </button>`).join("")}</div>`
      : "";
    const detail = hasDetail && (occ.location || occ.notes || subtasks.length)
      ? `<div class="event-detail">
          ${occ.location ? `<span class="event-loc">${icon("pin")}${E(occ.location)}</span>` : ""}
          ${occ.notes ? `<span class="event-note">${E(occ.notes)}</span>` : ""}
          ${subList}
        </div>`
      : "";

    return `<div class="event ${task.mode === "once" ? "is-once" : ""} ${occ.done ? "is-done" : ""} ${short ? "is-short" : ""} ${detail ? "has-detail" : ""}" style="${style}" data-act="event" data-id="${E(task.id)}" data-date="${occ.date}" data-start="${occ.startMin}" data-end="${occ.endMin}" title="${E(label)}" role="button" tabindex="0" aria-label="${E(label)}">
      <div class="event-tools">
        <span class="event-grip" data-grip="1" title="${task.mode === "once" ? "拖动任务改时间" : "拖动只调整这一次的时间"}">${icon("grip")}</span>
      </div>
      <span class="event-title">${title}</span>
      <span class="event-meta"><span>${timeText}</span>${task.mode === "long" ? `<span class="event-badge" title="长期坚持任务">${icon("repeat")}长期</span>` : ""}${subtasks.length ? `<span class="event-badge" title="子任务进度">${subDone}/${subtasks.length}</span>` : ""}${images.length ? `<span class="event-badge" title="含 ${images.length} 张图片">${icon("image")}${images.length > 1 ? images.length : ""}</span>` : ""}${occ.satisfaction ? `<span class="event-badge is-feel" title="任务满意度：${E(occ.satisfaction)}">${E(occ.satisfaction.slice(0, 2))}</span>` : ""}</span>
      ${detail}
      <span class="resize-handle" data-resize="1" title="拖动下边缘调整时长${task.mode === "long" ? "（仅这一次）" : ""}"></span>
    </div>`;
  }

  function emptyHTML(ctx) {
    const scope = ctx.view === "day" ? "这一天" : ctx.view === "3day" ? "这三天" : ctx.view === "week" ? "这一周" : "这个月";
    return `<div class="empty-state">
      ${sunSVG("empty-sun")}
      <h3 class="empty-title">${scope}还空着</h3>
      <p class="empty-text">右键单击（手机长按）空白时间段添加任务，<br>也可以先把课表一次性铺进来。</p>
      <div class="empty-actions">
        <button class="btn btn-primary" data-act="new-task" data-date="${U.ymd(ctx.anchor)}">＋ 新建任务</button>
        <button class="btn btn-quiet" data-act="import">导入课表</button>
      </div>
    </div>`;
  }

  /* ------------------------------------------------------------------ *
   * 时间网格（日 / 三日 / 周）
   * ------------------------------------------------------------------ */

  function sleepSegmentsFor(dateStr) {
    const out = [];
    const d = XY.store.diaryFor(dateStr);
    if (d && d.sleepStart && d.sleepEnd) {
      const start = XY.util.hmToMin(d.sleepStart);
      const end = XY.util.hmToMin(d.sleepEnd);
      if (start < end) {
        out.push({ start, end, kind: "same", label: `睡眠 ${d.sleepStart}–${d.sleepEnd}` });
      } else if (start > end) {
        if (end > 0) out.push({ start: 0, end, kind: "morning", label: `昨夜睡眠 00:00–${d.sleepEnd}` });
        // 晚上的前半段从下一天的日记反推，避免同一天重复。
      }
    }
    const nextDate = XY.util.ymd(XY.util.addDays(XY.util.parseYMD(dateStr), 1));
    const next = XY.store.diaryFor(nextDate);
    if (next && next.sleepStart && next.sleepEnd) {
      const start = XY.util.hmToMin(next.sleepStart);
      const end = XY.util.hmToMin(next.sleepEnd);
      if (start > end && start < 1440) {
        out.push({
          start,
          end: 1440,
          kind: "evening",
          label: `睡眠 ${next.sleepStart}–24:00（次日 ${next.sleepEnd}）`,
        });
      }
    }
    return out;
  }

  function sleepHTML(dateStr) {
    return sleepSegmentsFor(dateStr).map((seg) => {
      const top = (seg.start / 1440) * 100;
      const height = ((seg.end - seg.start) / 1440) * 100;
      if (height <= 0) return "";
      return `<div class="sleep-block is-${seg.kind}" style="top:${top.toFixed(4)}%;height:${height.toFixed(4)}%" title="${E(seg.label)}">
        <span class="sleep-label">${E(seg.label)}</span>
      </div>`;
    }).join("");
  }

  function diaryHTML(dateStr) {
    const diary = XY.store.diaryFor(dateStr);
    const weather = diary && (diary.weather || diary.temp)
      ? [diary.weather, diary.temp].filter(Boolean).join(" · ")
      : "";
    const feeling = diary && diary.feeling ? diary.feeling : "";
    const text = diary && diary.text ? diary.text : "";
    const sleep = diary && diary.sleepStart && diary.sleepEnd ? `${diary.sleepStart}–${diary.sleepEnd}` : "";
    return `<div class="diary-block ${text || feeling || sleep ? "has-content" : ""}" data-act="diary" data-date="${dateStr}" role="button" tabindex="0" title="1:00–6:00 日记 · 点击编辑">
      <div class="diary-head">
        <span class="diary-label">日记 · 1:00–6:00</span>
        ${weather ? `<span class="diary-weather">${E(weather)}</span>` : ""}
        ${sleep ? `<span class="diary-sleep">睡眠 ${E(sleep)}</span>` : ""}
      </div>
      ${feeling ? `<div class="diary-feeling">${E(feeling)}</div>` : ""}
      ${text ? `<div class="diary-text">${E(text)}</div>` : `<div class="diary-empty">写点什么 +</div>`}
    </div>`;
  }

  function renderTimeGrid(ctx) {
    const { view, anchor, range, state } = ctx;
    const dates = range.dates;
    const days = dates.length;
    const todayS = U.todayStr();
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const showNow = dates.some((d) => U.ymd(d) === todayS);

    let totalVisible = 0;
    dates.forEach((d) => {
      totalVisible += M.occurrencesOn(U.ymd(d), { includeHidden: false }).length;
    });

    const heads = dates.map((d) => {
      const ds = U.ymd(d);
      const isToday = ds === todayS;
      const wd = U.dow(d);
      return `<button class="day-head ${isToday ? "is-today" : ""} ${wd >= 6 ? "is-weekend" : ""}" data-act="go-day" data-date="${ds}" title="查看 ${U.cnDate(d)} ${U.cnWeekday(d)}">
        <span class="dh-dow">${U.cnWeekday(d)}</span>
        <span class="dh-date">${d.getDate()}</span>
        <span class="dh-month">${d.getMonth() + 1}月</span>
      </button>`;
    }).join("");

    const ticks = [];
    for (let h = 0; h < 24; h++) {
      ticks.push(`<div class="tick ${h === 12 ? "is-major" : ""}" style="top:${((h * 60) / 1440 * 100).toFixed(4)}%">${U.clock(h * 60)}</div>`);
    }

    const annivLists = dates.map((d) => XY.store.anniversariesOn(U.ymd(d)));
    const hasAnnivs = annivLists.some((list) => list.length);
    const annivLimit = view === "day" ? 5 : view === "3day" ? 2 : 1;
    const annivRow = hasAnnivs
      ? `<div class="anniv-row">
          <div class="anniv-gutter">${icon("gift")}<span>纪念日</span></div>
          <div class="anniv-cells">
            ${dates.map((d, i) => {
              const list = annivLists[i];
              const shown = list.slice(0, annivLimit);
              return `<div class="anniv-cell">
                ${shown.map((a) => `<button class="anniv-chip kind-${a.kind}" data-act="open-anniversary" data-id="${E(a.id)}" title="${E(a.title)}${a.repeat === "yearly" ? " · 每年" : ""}">${icon(a.kind === "birthday" ? "cake" : "gift")}<span>${E(a.title)}</span>${a.repeat === "yearly" ? '<small>每年</small>' : ""}</button>`).join("")}
                ${list.length > shown.length ? `<span class="anniv-more">+${list.length - shown.length}</span>` : ""}
              </div>`;
            }).join("")}
          </div>
        </div>`
      : "";

    const nowPct = (nowMin / 1440) * 100;
    const cols = dates.map((d) => {
      const ds = U.ymd(d);
      const isToday = ds === todayS;
      const wd = U.dow(d);
      const occurrences = M.occurrencesOn(ds, { includeHidden: false });
      layoutEvents(occurrences);
      const events = occurrences.map((o) => eventHTML(o)).join("");
      const lines = [];
      for (let h = 1; h < 24; h++) {
        lines.push(`<div class="hour-line ${h === 12 ? "is-midday" : ""}" style="top:${((h * 60) / 1440 * 100).toFixed(4)}%"></div>`);
        lines.push(`<div class="hour-line is-half" style="top:${(((h + 0.5) * 60) / 1440 * 100).toFixed(4)}%"></div>`);
      }
      return `<div class="day-col ${isToday ? "is-today" : ""} ${wd >= 6 ? "is-weekend" : ""}" data-date="${ds}">
        ${lines.join("")}
        ${sleepHTML(ds)}
        ${diaryHTML(ds)}
        ${events}
        ${isToday ? `<div class="now-line" style="top:${nowPct.toFixed(4)}%"><span class="now-sun"></span></div>` : ""}
      </div>`;
    }).join("");

    return `<div class="cal" data-view="${view}" style="--days:${days}">
      <div class="cal-head">
        <div class="cal-head-gutter">GMT+8</div>
        <div class="cal-heads">${heads}</div>
      </div>
      ${annivRow}
      <div class="cal-scroll">
        <div class="cal-inner">
          <div class="time-col">${ticks.join("")}${showNow ? `<div class="now-gutter" style="top:${nowPct.toFixed(4)}%">${U.clock(nowMin)}</div>` : ""}</div>
          <div class="cols">${cols}</div>
        </div>
      </div>
      ${totalVisible === 0 ? emptyHTML(ctx) : ""}
    </div>`;
  }

  /* ------------------------------------------------------------------ *
   * 月视图
   * ------------------------------------------------------------------ */

  function renderMonth(ctx) {
    const { anchor, range } = ctx;
    const todayS = U.todayStr();
    const startMonth = anchor.getMonth();
    const dows = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"]
      .map((d, i) => `<div class="month-dow ${i >= 5 ? "is-weekend" : ""}">${d}</div>`).join("");

    let totalVisible = 0;
    range.dates.forEach((d) => {
      totalVisible += M.occurrencesOn(U.ymd(d), { includeHidden: false }).length;
    });

    const cells = range.dates.map((d) => {
      const ds = U.ymd(d);
      const wd = U.dow(d);
      const isToday = ds === todayS;
      const other = d.getMonth() !== startMonth;
      const occurrences = M.occurrencesOn(ds, { includeHidden: false });
      const annivs = XY.store.anniversariesOn(ds);
      const diary = XY.store.diaryFor(ds);
      const hasSleep = sleepSegmentsFor(ds).length > 0;
      const hasDiary = !!(diary && (diary.text || diary.feeling || diary.weather || diary.sleepStart || diary.sleepEnd));
      const shown = occurrences.slice(0, annivs.length ? 3 : 4);
      const rest = occurrences.length - shown.length;
      const chips = shown.map((o) => {
        const label = `${U.humanTime(o.startMin)} ${o.title}`;
        return `<button class="m-chip ${o.done ? "is-done" : ""}" style="--c:${o.color}" data-act="event" data-id="${E(o.task.id)}" data-date="${ds}" title="${E(label)}">
          <span class="m-chip-bar"></span>
          <span class="m-chip-time">${U.humanTime(o.startMin)}</span>
          <span class="m-chip-title">${E(o.title)}</span>
        </button>`;
      }).join("");
      const annivChips = annivs.slice(0, 2).map((a) => `<button class="m-anniv kind-${a.kind}" data-act="open-anniversary" data-id="${E(a.id)}" title="${E(a.title)}${a.repeat === "yearly" ? " · 每年" : ""}">${icon(a.kind === "birthday" ? "cake" : "gift")}<span>${E(a.title)}</span></button>`).join("");
      const annivMore = annivs.length > 2 ? `<span class="m-anniv-more">+${annivs.length - 2}</span>` : "";
      const week = M.semesterWeek(ds);
      const weekBadge = wd === 1 && week >= 1 ? `<span class="m-week-badge">W${week}</span>` : "";
      return `<div class="month-cell ${other ? "is-other" : ""} ${isToday ? "is-today" : ""} ${wd >= 6 ? "is-weekend" : ""}" data-act="month-cell" data-date="${ds}" title="${U.cnDateFull(d)} ${U.cnWeekday(d)}" tabindex="0" role="button">
        <div class="m-cell-top">
          <span class="m-daynum">${d.getDate()}</span>
          ${hasSleep ? `<span class="m-sleep" title="这天有睡眠记录">睡</span>` : ""}
          ${hasDiary ? `<span class="m-diary" title="这天有日记">日记</span>` : ""}
          ${weekBadge}
        </div>
        <div class="m-annivs">${annivChips}${annivMore}</div>
        <div class="m-chips">${chips}</div>
        ${rest > 0 ? `<button class="m-more" data-act="month-cell" data-date="${ds}">+${rest} 更多</button>` : ""}
      </div>`;
    }).join("");

    return `<div class="month" data-view="month">
      <div class="month-scroll">
        <div class="month-grid">
          ${dows}
          ${cells}
        </div>
      </div>
      ${totalVisible === 0 ? emptyHTML(ctx) : ""}
    </div>`;
  }

  /* ------------------------------------------------------------------ *
   * 侧栏
   * ------------------------------------------------------------------ */

  function agendaHTML(todayS) {
    const items = M.occurrencesOn(todayS, { includeHidden: false });
    const done = items.filter((i) => i.done).length;
    const pct = items.length ? Math.round((done / items.length) * 100) : 0;
    const today = new Date();
    const shown = items.slice(0, 3);

    const agenda = shown.map((o) => {
      return `<button class="agenda-item ${o.done ? "is-done" : ""}" data-act="event" data-id="${E(o.task.id)}" data-date="${todayS}" title="${E(o.title)}">
        <span class="agenda-time">${U.humanTime(o.startMin)}</span>
        <span class="agenda-body"><b>${E(o.title)}</b><small>${o.location ? E(o.location) : E(o.typeName)}</small></span>
        <span class="agenda-dot" style="--c:${o.color}"></span>
      </button>`;
    }).join("");

    return `<div class="today-card">
      <div class="today-row">
        <span class="today-dow">TODAY · ${U.cnWeekday(today)}</span>
        <button class="today-add" data-act="new-task" data-date="${todayS}" title="添加今日任务" aria-label="添加今日任务">${icon("plus")}</button>
      </div>
      <div class="today-headline">
        <span class="today-date">${today.getMonth() + 1}月${today.getDate()}日</span>
        <span class="week-pill">${M.semesterInfo(todayS).label || "学期未设置"}</span>
      </div>
      <div class="today-meta">${items.length ? `${items.length} 项安排 · 已完成 ${done}` : "今天还没有安排"}</div>
      <div class="today-track"><span class="today-fill" style="width:${pct}%"></span></div>
      <div class="agenda">${agenda || '<div class="agenda-empty">今天还没有任务。<br>点右上角 ＋ 添加第一件事。</div>'}</div>
      ${items.length > 3 ? `<button class="agenda-more" data-act="go-day" data-date="${todayS}">还有 ${items.length - 3} 项 · 查看全天</button>` : ""}
    </div>`;
  }

  function renderRail(container, ctx) {
    const { state, range } = ctx;
    const todayS = U.todayStr();
    const visibleRange = M.occurrencesBetween(range.start, range.end, { includeHidden: true });
    const counts = {};
    visibleRange.forEach((o) => { counts[o.task.typeId] = (counts[o.task.typeId] || 0) + 1; });

    const legend = state.types.map((t) => {
      const hidden = state.settings.hiddenTypes.includes(t.id);
      return `<button class="legend-item ${hidden ? "is-off" : ""}" data-act="filter-type" data-type="${E(t.id)}" title="${hidden ? "显示" : "隐藏"}「${E(t.name)}」">
        <span class="legend-dot" style="--c:${t.color}"></span>
        <span class="legend-name">${E(t.name)}</span>
        <span class="legend-count">${counts[t.id] || 0}</span>
      </button>`;
    }).join("");

    const longTasks = state.tasks
      .filter((t) => t.mode === "long")
      .sort((a, b) => a.date.localeCompare(b.date));
    const lt = longTasks.map((t) => {
      const p = M.taskProgress(t, todayS);
      return `<button class="lt-item" data-act="event" data-id="${E(t.id)}" data-date="${todayS}" title="${E(t.title)} · ${p.done}/${p.total}">
        <span class="lt-top"><span class="lt-name">${E(t.title)}</span><span class="lt-count">${p.done}/${p.total}</span></span>
        <span class="lt-track"><span class="lt-fill" style="width:${p.percent}%;--c:${XY.store.typeColor(t.typeId)}"></span></span>
      </button>`;
    }).join("");

    container.innerHTML = `<div class="brand">
      ${sunSVG("brand-sun")}
      <div>
        <div class="brand-name">小阳计划桌</div>
        <div class="brand-sub">XIAOYANG · PLANNER</div>
      </div>
    </div>
    ${agendaHTML(todayS)}
    <div class="rail-block">
      <div class="rail-h"><span>类型 · 点击筛选</span></div>
      <div class="legend">${legend}</div>
    </div>
    <div class="rail-block">
      <div class="rail-h"><span>长期坚持</span><span>共 ${longTasks.length}</span></div>
      <div class="lt-list">${lt || '<div class="agenda-empty">还没有长期任务。添加时选“长期坚持”，或导入课表。</div>'}</div>
    </div>
    <div class="rail-footer">
      <button class="rail-btn is-primary" data-act="import">${icon("table")}导入课表</button>
      <button class="rail-btn is-slim" data-act="settings" title="设置与备份">${icon("settings")}设置</button>
    </div>`;
  }

  /* ------------------------------------------------------------------ *
   * 当前时间
   * ------------------------------------------------------------------ */

  function updateNow(root) {
    const now = new Date();
    const min = now.getHours() * 60 + now.getMinutes();
    const pct = ((min / 1440) * 100).toFixed(4) + "%";
    root.querySelectorAll(".now-line").forEach((line) => { line.style.top = pct; });
    const gutter = root.querySelector(".now-gutter");
    if (gutter) {
      gutter.style.top = pct;
      gutter.textContent = U.clock(min);
    }
  }

  /* ------------------------------------------------------------------ *
   * 对外渲染
   * ------------------------------------------------------------------ */

  function render(root, ctx) {
    const scroller = root.querySelector(".cal-scroll");
    if (scroller) lastScroll = scroller.scrollTop;
    const key = `${ctx.view}|${U.ymd(ctx.range.start)}|${U.ymd(ctx.range.end)}`;
    const keyChanged = key !== lastKey;

    root.innerHTML = ctx.view === "month" ? renderMonth(ctx) : renderTimeGrid(ctx);
    lastKey = key;

    const newScroller = root.querySelector(".cal-scroll");
    if (newScroller) {
      requestAnimationFrame(() => {
        const now = new Date();
        const dates = ctx.range.dates.map((d) => U.ymd(d));
        const defaultMin = dates.includes(U.todayStr()) ? Math.max(0, now.getHours() * 60 + now.getMinutes() - 110) : 7 * 60;
        const innerH = newScroller.querySelector(".cal-inner")?.offsetHeight || 1392;
        newScroller.scrollTop = keyChanged ? (defaultMin / 1440) * innerH - 6 : lastScroll;
      });
    }
  }

  XY.calendar = { render, renderRail, updateNow, sunSVG, icon };
})();
