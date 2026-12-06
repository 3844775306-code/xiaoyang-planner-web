/* 小阳计划桌 · 核心数据层
   纯本地：localStorage 保存任务与设置，IndexedDB 保存图片（见 images.js）。 */
(function () {
  "use strict";

  const XY = (window.XY = window.XY || {});
  const DAY_MS = 86400000;
  const STORAGE_KEY = "xiaoyang-planner.v1";
  const DOW_CN = ["一", "二", "三", "四", "五", "六", "日"];

  /* ------------------------------------------------------------------ *
   * 日期工具（全部基于本地时间的 YYYY-MM-DD，避开时区偏移）
   * ------------------------------------------------------------------ */

  function pad(n) { return String(n).padStart(2, "0"); }

  function ymd(d) {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function parseYMD(str) {
    if (!str) return null;
    const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(String(str).trim());
    if (!m) return null;
    const d = new Date(+m[1], +m[2] - 1, +m[3]);
    return isNaN(d.getTime()) ? null : d;
  }

  function today() { return new Date(); }

  function todayStr() { return ymd(today()); }

  function addDays(date, n) {
    const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    d.setDate(d.getDate() + n);
    return d;
  }

  function addMonths(date, n) {
    const d = new Date(date.getFullYear(), date.getMonth() + n, 1);
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(date.getDate(), last));
    return d;
  }

  function diffDays(a, b) {
    return Math.round(
      (Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) -
        Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / DAY_MS
    );
  }

  function dow(date) { return ((date.getDay() + 6) % 7) + 1; } // 周一=1 … 周日=7

  function startOfWeek(date) { return addDays(date, -(dow(date) - 1)); }

  function endOfWeek(date) { return addDays(startOfWeek(date), 6); }

  function startOfMonth(date) { return new Date(date.getFullYear(), date.getMonth(), 1); }

  function endOfMonth(date) { return new Date(date.getFullYear(), date.getMonth() + 1, 0); }

  function daysInMonth(date) { return endOfMonth(date).getDate(); }

  function hmToMin(hm) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(hm || ""));
    if (!m) return 0;
    return Math.min(24 * 60, Math.max(0, +m[1] * 60 + +m[2]));
  }

  function minToHM(min) {
    const m = Math.max(0, Math.min(24 * 60, Math.round(min)));
    return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
  }

  function humanTime(min) {
    const m = Math.max(0, Math.min(24 * 60, Math.round(min)));
    const h = Math.floor(m / 60);
    const mm = m % 60;
    return mm === 0 ? `${h}:00` : `${h}:${pad(mm)}`;
  }

  function clock(min) {
    const m = Math.max(0, Math.min(24 * 60, Math.round(min)));
    return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
  }

  function cnDate(date) { return `${date.getMonth() + 1}月${date.getDate()}日`; }

  function cnDateFull(date) { return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`; }

  function cnWeekday(date) { return `周${DOW_CN[dow(date) - 1]}`; }

  function relativeDay(dateStr) {
    const d = parseYMD(dateStr);
    if (!d) return "";
    const n = diffDays(today(), d);
    if (n === 0) return "今天";
    if (n === 1) return "明天";
    if (n === 2) return "后天";
    if (n === -1) return "昨天";
    if (n === -2) return "前天";
    if (n > 2 && n < 7) return `${n} 天后`;
    if (n < -2 && n > -7) return `${-n} 天前`;
    return "";
  }

  /* ------------------------------------------------------------------ *
   * 字符串 / DOM 小工具
   * ------------------------------------------------------------------ */

  function uid(prefix) {
    return (prefix || "t") + "_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function escapeHTML(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function clamp(n, min, max) { return Math.max(min, Math.min(max, n)); }

  function debounce(fn, wait) {
    let t = null;
    return function () {
      const args = arguments;
      clearTimeout(t);
      t = setTimeout(() => fn.apply(null, args), wait);
    };
  }

  /* ------------------------------------------------------------------ *
   * 学期
   * ------------------------------------------------------------------ */

  function defaultSemesterStart(now) {
    const year = now.getFullYear();
    const month = now.getMonth() + 1;
    let anchorYear = year;
    let targetMonth;
    if (month >= 8) { targetMonth = 8; }
    else if (month <= 1) { targetMonth = 8; anchorYear = year - 1; }
    else { targetMonth = 2; }
    let d = new Date(anchorYear, targetMonth, 1);
    while (dow(d) !== 1) d = addDays(d, 1);
    return ymd(d);
  }

  function semesterWeek(dateStr) {
    const s = XY.store.state.settings;
    const start = parseYMD(s.semesterStart);
    const d = parseYMD(dateStr);
    if (!start || !d) return 0;
    return Math.floor(diffDays(startOfWeek(start), startOfWeek(d)) / 7) + 1;
  }

  function semesterInfo(dateStr) {
    const s = XY.store.state.settings;
    const week = semesterWeek(dateStr);
    return {
      week,
      total: s.semesterWeeks,
      known: week >= 1 && week <= s.semesterWeeks,
      label: week >= 1 && week <= s.semesterWeeks ? `第 ${week} 周` : week > 0 ? `假期 · 第 ${week} 周` : "",
    };
  }

  /* ------------------------------------------------------------------ *
   * 模板与默认任务
   * ------------------------------------------------------------------ */

  const DEFAULT_TYPES = [
    { id: "course", name: "课程", color: "#3E7CB1" },
    { id: "socialwork", name: "社工", color: "#C9604A" },
    { id: "innovation", name: "科创", color: "#7869A8" },
    { id: "exercise", name: "锻炼", color: "#4E8A5C" },
    { id: "growth", name: "成长", color: "#C08A2E" },
    { id: "skill", name: "技能", color: "#B86A88" },
    { id: "social", name: "社交", color: "#4E8A8A" },
    { id: "entertainment", name: "娱乐", color: "#A46A3C" },
  ];

  const DIARY_FEELINGS = ["非常充实", "比较充实", "有点混", "受到打扰", "摆烂"];
  const TASK_FEELINGS = ["高效", "充实", "受到打扰", "困", "比较混", "时间太少了"];

  const OLD_TYPE_IDS = ["homework", "study", "sport", "life", "interest", "other"];
  const TYPE_PALETTE = ["#3E7CB1", "#C9604A", "#7869A8", "#4E8A5C", "#C08A2E", "#B86A88", "#4E8A8A", "#A46A3C", "#6E7F85", "#8A6A9E"];

  // 标题/备注/地点里的关键词 -> 类型。权重用于处理“英语学习”“游戏 AI”这类多关键词冲突。
  const TYPE_KEYWORDS = {
    course: [
      ["课程", 5], ["课程设计", 5], ["上课", 5], ["课堂", 4], ["教材", 4], ["选课", 4],
      ["期中", 4], ["期末", 4], ["考试", 4], ["补考", 4], ["重修", 4], ["习题", 4],
      ["大物", 5], ["大学物理", 4], ["高数", 5], ["高等数学", 5], ["数学", 3], ["物理", 3], ["化学", 3],
      ["电路", 4], ["电子电路", 5], ["数逻", 5], ["数字逻辑", 5], ["马原", 5], ["马克思主义", 5],
      ["运筹", 4], ["数据与算法", 5], ["计算机", 3], ["程序设计", 4], ["实验报告", 4], ["作业", 2],
      ["电电", 5], ["数算", 4], ["电原", 4], ["补习", 3], ["复习", 2], ["预习", 2], ["实验课", 4],
    ],
    socialwork: [
      ["班会", 6], ["学代会", 5], ["内联", 5], ["学生工作", 5], ["团委", 5], ["团支部", 4],
      ["班委", 4], ["志愿", 4], ["志愿者", 4], ["报销", 4], ["推送", 3], ["宣传", 2],
      ["招新", 5], ["社工", 5], ["社会工作", 5], ["迎新", 4], ["学生会", 5], ["骨干培训", 4],
      ["党员", 3], ["党课", 4], ["团课", 4], ["训练营", 2], ["组织", 2], ["动员", 4], ["劳动", 3],
      ["开会", 5], ["会议", 4], ["例会", 4], ["社团", 4],
    ],
    innovation: [
      ["科创", 6], ["科研", 6], ["SRT", 6], ["竞赛", 5], ["机器人", 5], ["RoboMaster", 5],
      ["编程", 4], ["算法", 3], ["大创", 5], ["挑战杯", 5], ["数模", 4], ["电赛", 4],
      ["论文", 4], ["项目", 3], ["AI", 4], ["人工智能", 5], ["讲座", 5], ["工作坊", 2],
      ["实验", 2], ["CAD", 3], ["鸿蒙", 3], ["开发", 3],
    ],
    exercise: [
      ["游泳", 6], ["羽毛球", 5], ["跑步", 5], ["夜跑", 5], ["健身", 5], ["乒乓", 5],
      ["体育", 4], ["锻炼", 5], ["运动", 4], ["拉伸", 4], ["爬山", 4], ["骑行", 4],
      ["球", 2], ["体测", 5], ["挑杯", 4], ["比赛", 2], ["军训", 4],
    ],
    growth: [
      ["日记", 5], ["复盘", 5], ["反思", 4], ["阅读", 4], ["读书", 4], ["冥想", 4],
      ["心理", 3], ["情商", 4], ["成长", 5], ["计划", 2], ["总结", 3], ["整理", 2],
      ["笔记", 2], ["TED", 4], ["学习", 1], ["自习", 3], ["看病", 3], ["转诊", 3], ["理发", 2],
      ["洗衣服", 2], ["快递", 2], ["缴费", 2],
    ],
    skill: [
      ["音乐", 5], ["钢琴", 5], ["吉他", 5], ["乐器", 5], ["唱歌", 4], ["声乐", 5],
      ["英语", 5], ["口语", 5], ["听力", 4], ["单词", 5], ["词汇", 5], ["写作", 4],
      ["演讲", 4], ["CAD", 4], ["PS", 4], ["剪辑", 4], ["摄影", 4], ["软件", 4],
      ["办公", 4], ["编程", 3], ["视频", 3], ["技能", 5], ["手语", 4], ["书法", 4],
    ],
    social: [
      ["约饭", 6], ["聚餐", 5], ["吃饭", 4], ["饭", 2], ["聚会", 5], ["团建", 4],
      ["朋友", 3], ["社交", 5], ["生日", 4], ["聊天", 4], ["咖啡", 2], ["见面", 3],
      ["拜访", 4], ["请客", 4], ["桌游", 2], ["共感", 3], ["联系", 2], ["咨询", 2], ["交流", 2], ["沟通", 2],
    ],
    entertainment: [
      ["电影", 6], ["观影", 6], ["游戏", 4], ["综艺", 5], ["演唱会", 5], ["音乐节", 6], ["音乐会", 6], ["音乐剧", 6],
      ["游玩", 4], ["旅游", 4], ["逛街", 4], ["桌游", 4], ["博物馆", 4], ["休息", 3],
      ["追剧", 4], ["动漫", 4], ["合唱", 4], ["手作", 3], ["诗社", 3], ["舞蹈", 3],
      ["剧本杀", 5], ["密室", 4], ["人世间", 4],
    ],
  };
  const TYPE_ORDER = ["course", "socialwork", "innovation", "exercise", "skill", "social", "entertainment", "growth"];

  function classifyTask(title, notes, location) {
    const text = [title, notes, location].filter(Boolean).join(" ").toLowerCase();
    let best = "growth";
    let bestScore = 0;
    TYPE_ORDER.forEach((type) => {
      const score = (TYPE_KEYWORDS[type] || []).reduce((sum, [word, weight]) => (
        text.includes(String(word).toLowerCase()) ? sum + weight : sum
      ), 0);
      if (score > bestScore) {
        best = type;
        bestScore = score;
      }
    });
    return best;
  }

  function defaultTask(overrides) {
    const t = {
      id: uid(),
      title: "",
      typeId: "growth",
      mode: "once",
      date: todayStr(),
      start: "09:00",
      end: "10:00",
      endDate: "",
      repeat: { freq: "weekly", weekdays: [] },
      location: "",
      notes: "",
      subtasks: [],
      imageIds: [],
      done: false,
      completions: {},
      exceptions: {},
      feeling: "",
      satisfaction: "",
      demo: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    return Object.assign(t, overrides || {});
  }

  function normalizeDiary(raw, dateStr) {
    const source = raw && typeof raw === "object" ? raw : {};
    const date = parseYMD(dateStr) ? dateStr : (parseYMD(source.date) ? source.date : todayStr());
    const hm = (value) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value || "")) ? String(value) : "";
    return {
      date,
      text: String(source.text || ""),
      weather: String(source.weather || ""),
      temp: String(source.temp || ""),
      feeling: DIARY_FEELINGS.includes(source.feeling) ? source.feeling : "",
      sleepStart: hm(source.sleepStart),
      sleepEnd: hm(source.sleepEnd),
      updatedAt: typeof source.updatedAt === "string" ? source.updatedAt : "",
    };
  }

  function normalizeDiaries(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const out = {};
    Object.keys(raw).forEach((date) => {
      if (!parseYMD(date)) return;
      const item = normalizeDiary(raw[date], date);
      if (item.text || item.weather || item.temp || item.feeling || item.sleepStart || item.sleepEnd) out[date] = item;
    });
    return out;
  }

  function normalizeAnniversary(raw) {
    const kind = ["birthday", "anniversary", "festival", "other"].includes(raw && raw.kind) ? raw.kind : "anniversary";
    const date = raw && parseYMD(raw.date) ? raw.date : todayStr();
    return {
      id: raw && raw.id ? String(raw.id) : uid("a"),
      title: String((raw && raw.title) || "纪念日").trim() || "纪念日",
      date,
      repeat: raw && raw.repeat === "once" ? "once" : "yearly",
      kind,
      notes: String((raw && raw.notes) || "").slice(0, 600),
      createdAt: raw && raw.createdAt ? raw.createdAt : new Date().toISOString(),
    };
  }

  function anniversaryOn(item, dateStr) {
    const base = parseYMD(item.date);
    const d = parseYMD(dateStr);
    if (!base || !d) return false;
    if (item.repeat === "once") return dateStr === item.date;
    let day = base.getDate();
    if (base.getMonth() === 1 && day === 29) {
      const leap = new Date(d.getFullYear(), 1, 29).getMonth() === 1;
      if (!leap) day = 28;
    }
    return d.getMonth() === base.getMonth() && d.getDate() === day;
  }

  function nextAnniversaryDate(item, fromDate) {
    const from = fromDate ? new Date(fromDate.getFullYear(), fromDate.getMonth(), fromDate.getDate()) : parseYMD(todayStr());
    const base = parseYMD(item.date);
    if (!base) return null;
    if (item.repeat === "once") return base >= from ? base : null;
    for (let year = from.getFullYear(); year <= from.getFullYear() + 1; year++) {
      let day = base.getDate();
      const leap = new Date(year, 1, 29).getMonth() === 1;
      if (base.getMonth() === 1 && day === 29 && !leap) day = 28;
      const next = new Date(year, base.getMonth(), day);
      if (next >= from) return next;
    }
    return null;
  }

  function normalizeSubtask(raw) {
    const s = raw && typeof raw === "object" ? raw : {};
    const out = {
      id: s.id ? s.id : uid("s"),
      text: s.text != null ? String(s.text) : "",
      done: !!s.done,
    };
    if (s.origin && typeof s.origin === "object") out.origin = normalizeTask(s.origin);
    return out;
  }

  function normalizeTask(raw) {
    const t = defaultTask();
    if (!raw || typeof raw !== "object") return t;
    Object.keys(t).forEach((k) => {
      if (raw[k] !== undefined && raw[k] !== null) t[k] = raw[k];
    });
    if (!Array.isArray(t.subtasks)) t.subtasks = [];
    t.subtasks = t.subtasks.map(normalizeSubtask);
    if (!Array.isArray(t.imageIds)) t.imageIds = [];
    if (!t.completions || typeof t.completions !== "object") t.completions = {};
    if (!t.exceptions || typeof t.exceptions !== "object") t.exceptions = {};
    t.feeling = String(t.feeling || "");
    t.satisfaction = TASK_FEELINGS.includes(t.satisfaction) ? t.satisfaction : "";
    if (!t.repeat || typeof t.repeat !== "object") t.repeat = { freq: "weekly", weekdays: [] };
    if (!Array.isArray(t.repeat.weekdays)) t.repeat.weekdays = [];
    if (t.repeat.weekNumbers && !Array.isArray(t.repeat.weekNumbers)) t.repeat.weekNumbers = [];
    if (t.repeat.skipDates && !Array.isArray(t.repeat.skipDates)) t.repeat.skipDates = [];
    if (Array.isArray(t.repeat.weekNumbers) && t.repeat.weekNumbers.length && !parseYMD(t.repeat.weekAnchor)) {
      t.repeat.weekAnchor = t.date;
    }
    t.mode = t.mode === "long" ? "long" : "once";
    t.start = /^\d{1,2}:\d{2}$/.test(t.start) ? t.start : "09:00";
    t.end = /^\d{1,2}:\d{2}$/.test(t.end) ? t.end : "10:00";
    if (hmToMin(t.start) > 23 * 60 + 30 || hmToMin(t.start) >= 24 * 60) t.start = "23:30";
    if (hmToMin(t.end) > 23 * 60 + 59) t.end = "23:59";
    if (hmToMin(t.end) <= hmToMin(t.start)) t.end = minToHM(Math.min(23 * 60 + 59, hmToMin(t.start) + 60));
    t.date = parseYMD(t.date) ? t.date : todayStr();
    if (t.mode === "long") {
      if (!parseYMD(t.endDate) || t.endDate < t.date) t.endDate = ymd(addDays(parseYMD(t.date), 112));
      if (!t.repeat.weekdays.length) t.repeat.weekdays = [dow(parseYMD(t.date))];
    } else {
      t.endDate = "";
    }
    t.typeId = t.typeId || "growth";
    t.title = String(t.title || "");
    t.location = String(t.location || "");
    t.notes = String(t.notes || "");
    t.demo = !!t.demo;
    return t;
  }

  function seedDemo(state) {
    if (state.tasks.length || state.settings.demoSeeded) return;
    const now = today();
    const monday = startOfWeek(now);
    const todayS = ymd(now);
    const demo = [];

    demo.push(normalizeTask({
      demo: true, title: "高等数学", typeId: "course", mode: "long",
      date: ymd(addDays(monday, 1)), start: "08:00", end: "09:40",
      endDate: ymd(addDays(monday, 16 * 7)),
      repeat: { freq: "weekly", weekdays: [2], weekNumbers: [] },
      location: "教三楼 201", notes: "长期课程 · 每周二 08:00–09:40",
    }));

    demo.push(normalizeTask({
      demo: true, title: "大学英语", typeId: "course", mode: "long",
      date: ymd(addDays(monday, 3)), start: "10:00", end: "11:40",
      endDate: ymd(addDays(monday, 16 * 7)),
      repeat: { freq: "weekly", weekdays: [4], weekNumbers: [] },
      location: "文科楼 B203", notes: "长期课程 · 每周四 10:00–11:40",
    }));

    demo.push(normalizeTask({
      demo: true, title: "夜跑 5 公里", typeId: "exercise", mode: "long",
      date: ymd(monday), start: "18:30", end: "19:10",
      endDate: ymd(addDays(monday, 8 * 7)),
      repeat: { freq: "weekly", weekdays: [1, 3], weekNumbers: [] },
      location: "操场", notes: "状态不好就慢跑，先出门。",
    }));

    demo.push(normalizeTask({
      demo: true, title: "背 50 个单词", typeId: "skill", mode: "long",
      date: ymd(addDays(now, -7)), start: "07:30", end: "07:50",
      endDate: ymd(addDays(now, 30)),
      repeat: { freq: "daily", weekdays: [], weekNumbers: [] },
      location: "书桌", notes: "用词卡过一遍，错的抄进生词本。",
    }));

    demo.push(normalizeTask({
      demo: true, title: "小组讨论：课程设计", typeId: "course", mode: "once",
      date: todayS, start: "14:00", end: "15:30",
      location: "图书馆 3F 研讨间", notes: "带交互稿和三个待定问题。",
      subtasks: [
        { id: uid("s"), text: "带上原型草图", done: true },
        { id: uid("s"), text: "准备 3 个问题", done: false },
        { id: uid("s"), text: "确认下次分工", done: false },
      ],
    }));

    demo.push(normalizeTask({
      demo: true, title: "交《数据结构》实验报告", typeId: "course", mode: "once",
      date: todayS, start: "21:00", end: "21:30",
      location: "线上提交", notes: "提交到课程平台，记得附运行截图。",
    }));

    demo.push(normalizeTask({
      demo: true, title: "整理本周笔记", typeId: "growth", mode: "once",
      date: ymd(addDays(now, 1)), start: "19:00", end: "20:00",
      location: "书桌",
    }));

    demo.push(normalizeTask({
      demo: true, title: "社团例会", typeId: "socialwork", mode: "once",
      date: ymd(addDays(monday, 7)), start: "16:00", end: "17:00",
      location: "学生活动中心 302",
    }));

    state.tasks = demo;
    state.settings.demoSeeded = true;
  }

  /* ------------------------------------------------------------------ *
   * 数据仓库
   * ------------------------------------------------------------------ */

  const store = {
    state: null,
    storageOK: true,
    lastSavedAt: null,

    defaults() {
      const now = today();
      return {
        version: 1,
        types: DEFAULT_TYPES.map((t) => ({ ...t })),
        tasks: [],
        anniversaries: [],
        diaries: {},
        settings: {
          semesterStart: defaultSemesterStart(now),
          semesterWeeks: 20,
          view: "week",
          anchor: ymd(now),
          hiddenTypes: [],
          bannerDismissed: false,
          demoSeeded: false,
          myDataVersion: 0,
          typeSchemaVersion: 3,
          syncEnabled: false,
          syncAuto: true,
          syncRoom: "xiaoyang",
          syncDeviceId: "",
          syncRev: 0,
          syncDirty: true,
          syncLastAt: "",
          wpsSyncEnabled: false,
          wpsImportEnabled: true,
          wpsImportedAt: "",
          wpsImportedCount: 0,
          wpsLastAt: "",
          wpsLastError: "",
          supabaseEnabled: false,
          supabaseSpace: "",
          supabaseLastAt: "",
          supabaseRev: 0,
          supabaseLastError: "",
          supabaseConflict: false,
          cloudDirty: true,
          fontFamily: "default",
          eventFontSize: "normal",
        },
      };
    },

    normalize(raw) {
      const base = this.defaults();
      const rawSettings = raw && raw.settings ? raw.settings : {};
      const state = Object.assign(base, raw || {});
      state.settings = Object.assign(base.settings, rawSettings);
      if (!raw) state.settings.typeSchemaVersion = 3;
      else if (rawSettings.typeSchemaVersion === undefined) state.settings.typeSchemaVersion = 0;
      state.settings.typeSchemaVersion = Number(state.settings.typeSchemaVersion) || 0;
      if (!Array.isArray(state.types) || !state.types.length) state.types = DEFAULT_TYPES.map((t) => ({ ...t }));
      state.types = state.types
        .filter((t) => t && t.id && t.name)
        .map((t) => ({ id: String(t.id), name: String(t.name), color: /^#[0-9a-fA-F]{6}$/.test(t.color) ? t.color : "#6E7F85" }));
      if (!Array.isArray(state.tasks)) state.tasks = [];
      state.tasks = state.tasks.map(normalizeTask);
      if (!Array.isArray(state.anniversaries)) state.anniversaries = [];
      state.anniversaries = state.anniversaries.filter((a) => a && a.date).map(normalizeAnniversary);
      state.diaries = normalizeDiaries(state.diaries);
      if (!Number.isFinite(Number(state.settings.myDataVersion))) state.settings.myDataVersion = 0;
      if (!state.settings.syncRoom || !/^[a-zA-Z0-9_-]{2,40}$/.test(String(state.settings.syncRoom))) {
        state.settings.syncRoom = "xiaoyang";
      }
      if (!state.settings.syncDeviceId) state.settings.syncDeviceId = uid("dev");
      state.settings.syncEnabled = !!state.settings.syncEnabled;
      state.settings.syncAuto = state.settings.syncAuto !== false;
      state.settings.syncDirty = state.settings.syncDirty !== false;
      state.settings.syncRev = Math.max(0, parseInt(state.settings.syncRev, 10) || 0);
      state.settings.syncLastAt = typeof state.settings.syncLastAt === "string" ? state.settings.syncLastAt : "";
      state.settings.wpsSyncEnabled = state.settings.wpsSyncEnabled === true;
      state.settings.wpsImportEnabled = state.settings.wpsImportEnabled !== false;
      state.settings.wpsImportedAt = typeof state.settings.wpsImportedAt === "string" ? state.settings.wpsImportedAt : "";
      state.settings.wpsImportedCount = Math.max(0, parseInt(state.settings.wpsImportedCount, 10) || 0);
      state.settings.wpsLastAt = typeof state.settings.wpsLastAt === "string" ? state.settings.wpsLastAt : "";
      state.settings.wpsLastError = typeof state.settings.wpsLastError === "string" ? state.settings.wpsLastError : "";
      state.settings.supabaseEnabled = state.settings.supabaseEnabled === true;
      state.settings.supabaseSpace = typeof state.settings.supabaseSpace === "string" ? state.settings.supabaseSpace : "";
      state.settings.supabaseLastAt = typeof state.settings.supabaseLastAt === "string" ? state.settings.supabaseLastAt : "";
      state.settings.supabaseRev = Math.max(0, parseInt(state.settings.supabaseRev, 10) || 0);
      state.settings.supabaseLastError = typeof state.settings.supabaseLastError === "string" ? state.settings.supabaseLastError : "";
      state.settings.supabaseConflict = state.settings.supabaseConflict === true;
      state.settings.cloudDirty = state.settings.cloudDirty !== false;
      state.settings.fontFamily = ["default", "song", "kai", "mono"].includes(state.settings.fontFamily) ? state.settings.fontFamily : "default";
      state.settings.eventFontSize = ["small", "normal", "large", "xlarge"].includes(state.settings.eventFontSize) ? state.settings.eventFontSize : "normal";
      state.settings.semesterWeeks = clamp(parseInt(state.settings.semesterWeeks, 10) || 20, 1, 60);
      if (!parseYMD(state.settings.semesterStart)) state.settings.semesterStart = defaultSemesterStart(today());
      if (!parseYMD(state.settings.anchor)) state.settings.anchor = todayStr();
      if (!["day", "3day", "week", "month"].includes(state.settings.view)) state.settings.view = "week";
      if (!Array.isArray(state.settings.hiddenTypes)) state.settings.hiddenTypes = [];
      state.settings.hiddenTypes = state.settings.hiddenTypes.filter((id) => state.types.some((t) => t.id === id));
      return state;
    },

    load() {
      let raw = null;
      try {
        raw = localStorage.getItem(STORAGE_KEY);
      } catch (err) {
        this.storageOK = false;
        console.warn("localStorage 不可用，本次修改不会被保存。", err);
      }
      if (raw) {
        try {
          this.state = this.normalize(JSON.parse(raw));
        } catch (err) {
          console.error("计划数据读取失败，已使用新数据。", err);
          this.state = this.normalize(null);
        }
      } else {
        this.state = this.normalize(null);
        seedDemo(this.state);
        this.save();
      }
      return this.state;
    },

    save(opts) {
      if (!this.state) return false;
      if (!opts || opts.sync !== false) {
        this.state.settings.syncDirty = true;
        this.state.settings.cloudDirty = true;
      }
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
        this.storageOK = true;
        this.lastSavedAt = new Date();
        if (!opts || opts.sync !== false) {
          try { window.dispatchEvent(new CustomEvent("xy-local-save")); } catch (err) { /* 忽略 */ }
        }
        return true;
      } catch (err) {
        this.storageOK = false;
        console.warn("保存失败（可能是本地存储空间不足）。", err);
        return false;
      }
    },

    reset() {
      this.state = this.normalize(null);
      seedDemo(this.state);
      this.save();
    },

    clearAll() {
      this.state.tasks = [];
      this.state.anniversaries = [];
      this.state.diaries = {};
      this.state.settings.bannerDismissed = true;
      this.save();
    },

    removeDemo() {
      this.state.tasks = this.state.tasks.filter((t) => !t.demo);
      this.state.settings.demoSeeded = true;
      this.save();
    },

    /* -- types -------------------------------------------------------- */
    typeById(id) {
      return this.state.types.find((t) => t.id === id) || this.state.types[this.state.types.length - 1];
    },

    typeColor(id) {
      const t = this.typeById(id);
      return t ? t.color : "#6E7F85";
    },

    addType(name, color) {
      const id = "type_" + Date.now().toString(36);
      this.state.types.push({ id, name: name || "新类型", color: color || TYPE_PALETTE[this.state.types.length % TYPE_PALETTE.length] });
      this.save();
      return id;
    },

    updateType(id, patch) {
      const t = this.typeById(id);
      if (!t) return;
      if (patch.name !== undefined) t.name = String(patch.name).trim() || t.name;
      if (patch.color !== undefined) t.color = patch.color;
      this.save();
    },

    deleteType(id) {
      if (this.state.types.length <= 1) return false;
      const fallback = this.state.types.find((t) => t.id === "growth" && t.id !== id) ||
        this.state.types.find((t) => t.id !== id);
      if (!fallback) return false;
      const used = this.state.tasks.filter((t) => t.typeId === id);
      used.forEach((t) => { t.typeId = fallback.id; });
      this.state.types = this.state.types.filter((t) => t.id !== id);
      this.state.settings.hiddenTypes = this.state.settings.hiddenTypes.filter((x) => x !== id);
      this.save();
      return true;
    },

    migrateTaskTypes() {
      const state = this.state;
      if (!state) return 0;
      const oldIds = new Set(OLD_TYPE_IDS);
      const newIds = new Set(DEFAULT_TYPES.map((t) => t.id));
      const custom = state.types.filter((t) => !oldIds.has(t.id) && !newIds.has(t.id));
      state.types = DEFAULT_TYPES.map((t) => ({ ...t })).concat(custom);
      const ids = new Set(state.types.map((t) => t.id));
      let changed = 0;
      state.tasks.forEach((t) => {
        if (oldIds.has(t.typeId) || !ids.has(t.typeId)) {
          t.typeId = classifyTask(t.title, t.notes, t.location);
          changed += 1;
        }
      });
      state.settings.hiddenTypes = [];
      state.settings.typeSchemaVersion = 3;
      this.save();
      return changed;
    },

    /* -- tasks -------------------------------------------------------- */
    taskById(id) {
      return this.state.tasks.find((t) => t.id === id) || null;
    },

    upsertTask(task) {
      const clean = normalizeTask(task);
      clean.updatedAt = new Date().toISOString();
      const idx = this.state.tasks.findIndex((t) => t.id === clean.id);
      if (idx >= 0) this.state.tasks[idx] = clean;
      else this.state.tasks.push(clean);
      this.save();
      return clean;
    },

    deleteTask(id) {
      const idx = this.state.tasks.findIndex((t) => t.id === id);
      if (idx < 0) return null;
      const [removed] = this.state.tasks.splice(idx, 1);
      this.save();
      return removed;
    },

    nestTask(taskId, targetId) {
      if (!taskId || !targetId || taskId === targetId) return null;
      const task = this.taskById(taskId);
      const target = this.taskById(targetId);
      if (!task || !target) return null;
      const snapshot = normalizeTask(JSON.parse(JSON.stringify(task)));
      this.state.tasks = this.state.tasks.filter((t) => t.id !== taskId);
      target.subtasks = Array.isArray(target.subtasks) ? target.subtasks : [];
      const sub = { id: uid("s"), text: task.title, done: false, origin: snapshot };
      target.subtasks.push(sub);
      this.save();
      return { subId: sub.id, targetId, snapshot };
    },

    takeSubtask(parentId, subId) {
      const parent = this.taskById(parentId);
      if (!parent) return null;
      const removeFrom = (list) => {
        if (!Array.isArray(list)) return null;
        const idx = list.findIndex((s) => s.id === subId);
        if (idx < 0) return null;
        return list.splice(idx, 1)[0];
      };
      let sub = removeFrom(parent.subtasks);
      if (!sub) {
        Object.keys(parent.exceptions || {}).forEach((date) => {
          if (sub) return;
          const ex = parent.exceptions[date];
          if (ex && Array.isArray(ex.subtasks)) sub = removeFrom(ex.subtasks);
        });
      }
      if (!sub) return null;
      // 结构变化对所有出现生效，避免其它周次留下孤儿子任务。
      Object.keys(parent.exceptions || {}).forEach((date) => {
        const ex = parent.exceptions[date];
        if (ex && Array.isArray(ex.subtasks)) ex.subtasks = ex.subtasks.filter((s) => s.id !== subId);
      });
      return sub;
    },

    attachSubtask(targetId, sub) {
      const target = this.taskById(targetId);
      if (!target || !sub) return null;
      target.subtasks = Array.isArray(target.subtasks) ? target.subtasks : [];
      target.subtasks.push(sub);
      this.save();
      return sub;
    },

    /* -- diaries ------------------------------------------------------ */
    diaryFor(dateStr) {
      return this.state.diaries[dateStr] || null;
    },

    upsertDiary(dateStr, patch) {
      if (!parseYMD(dateStr)) return null;
      const current = this.state.diaries[dateStr] || {};
      const item = normalizeDiary(Object.assign({}, current, patch || {}, {
        date: dateStr,
        updatedAt: new Date().toISOString(),
      }), dateStr);
      if (!item.text && !item.weather && !item.temp && !item.feeling && !item.sleepStart && !item.sleepEnd) delete this.state.diaries[dateStr];
      else this.state.diaries[dateStr] = item;
      this.save();
      return item;
    },

    deleteDiary(dateStr) {
      delete this.state.diaries[dateStr];
      this.save();
    },

    /* -- anniversaries ------------------------------------------------ */
    addAnniversary(item) {
      const clean = normalizeAnniversary(item);
      clean.createdAt = new Date().toISOString();
      this.state.anniversaries.push(clean);
      this.save();
      return clean;
    },

    updateAnniversary(id, patch) {
      const item = this.state.anniversaries.find((a) => a.id === id);
      if (!item) return null;
      const merged = normalizeAnniversary(Object.assign({}, item, patch));
      merged.id = id;
      const idx = this.state.anniversaries.findIndex((a) => a.id === id);
      this.state.anniversaries[idx] = merged;
      this.save();
      return merged;
    },

    deleteAnniversary(id) {
      this.state.anniversaries = this.state.anniversaries.filter((a) => a.id !== id);
      this.save();
    },

    anniversariesOn(dateStr) {
      return this.state.anniversaries.filter((a) => anniversaryOn(a, dateStr));
    },

    upcomingAnniversaries(limit) {
      const from = today();
      return this.state.anniversaries
        .map((a) => ({ item: a, next: nextAnniversaryDate(a, from) }))
        .filter((x) => x.next)
        .sort((a, b) => a.next - b.next)
        .slice(0, limit || 8);
    },

    applyMyData(data) {
      if (!data || !Array.isArray(data.tasks)) return 0;
      this.state.tasks = data.tasks.map(normalizeTask);
      this.state.anniversaries = Array.isArray(data.anniversaries) ? data.anniversaries.map(normalizeAnniversary) : [];
      if (parseYMD(data.semesterStart)) this.state.settings.semesterStart = data.semesterStart;
      if (data.semesterWeeks) this.state.settings.semesterWeeks = clamp(parseInt(data.semesterWeeks, 10) || 20, 1, 60);
      this.state.settings.demoSeeded = true;
      this.state.settings.bannerDismissed = true;
      this.state.settings.myDataVersion = Number(data.version) || 1;
      this.state.settings.hiddenTypes = [];
      this.save();
      return this.state.tasks.length;
    },

    toggleDone(taskId, dateStr, force) {
      const task = this.taskById(taskId);
      if (!task) return;
      const done = force === undefined ? !isDone(task, dateStr) : !!force;
      if (task.mode === "once") {
        task.done = done;
      } else {
        task.completions = task.completions || {};
        if (done) task.completions[dateStr] = true;
        else delete task.completions[dateStr];
      }
      task.updatedAt = new Date().toISOString();
      this.save();
    },
  };

  /* ------------------------------------------------------------------ *
   * 重复规则
   * ------------------------------------------------------------------ */

  function isOccurrenceOn(task, dateStr) {
    if (task.mode === "once") return task.date === dateStr;
    if (!task.endDate || dateStr < task.date || dateStr > task.endDate) return false;
    const exception = task.exceptions && task.exceptions[dateStr];
    if (exception && exception.deleted) return false;
    const start = parseYMD(task.date);
    const d = parseYMD(dateStr);
    if (!start || !d) return false;
    const rep = task.repeat || {};
    if (Array.isArray(rep.skipDates) && rep.skipDates.includes(dateStr)) return false;
    const freq = rep.freq || "weekly";
    const interval = Math.max(1, parseInt(rep.interval, 10) || 1);

    if (freq === "daily") {
      const n = diffDays(start, d);
      return n >= 0 && n % interval === 0;
    }

    if (freq === "weekly") {
      const weekdays = Array.isArray(rep.weekdays) && rep.weekdays.length ? rep.weekdays : [dow(start)];
      if (!weekdays.includes(dow(d))) return false;
      const anchor = parseYMD(rep.weekAnchor) || start;
      const weekNo = Math.floor(diffDays(startOfWeek(anchor), startOfWeek(d)) / 7) + 1;
      if (Array.isArray(rep.weekNumbers) && rep.weekNumbers.length) {
        return rep.weekNumbers.includes(weekNo);
      }
      return (weekNo - 1) % interval === 0;
    }

    if (freq === "monthly") {
      if (d.getDate() !== start.getDate()) return false;
      const months = (d.getFullYear() - start.getFullYear()) * 12 + d.getMonth() - start.getMonth();
      return months >= 0 && months % interval === 0;
    }

    return false;
  }

  function isDone(task, dateStr) {
    if (task.mode === "once") return !!task.done;
    return !!(task.completions && task.completions[dateStr]);
  }

  function occurrenceOn(task, dateStr) {
    if (!isOccurrenceOn(task, dateStr)) return null;
    if (store.state.settings.hiddenTypes.includes(task.typeId)) return null;
    const ex = task.mode === "long" && task.exceptions ? task.exceptions[dateStr] : null;
    return {
      task,
      date: dateStr,
      startMin: ex && ex.start ? hmToMin(ex.start) : hmToMin(task.start),
      endMin: ex && ex.end ? hmToMin(ex.end) : hmToMin(task.end),
      title: ex && ex.title !== undefined ? ex.title : task.title,
      location: ex && ex.location !== undefined ? ex.location : task.location,
      notes: ex && ex.notes !== undefined ? ex.notes : task.notes,
      subtasks: ex && Array.isArray(ex.subtasks) ? ex.subtasks : task.subtasks,
      feeling: ex && ex.feeling !== undefined ? ex.feeling : task.feeling,
      satisfaction: ex && ex.satisfaction !== undefined ? ex.satisfaction : task.satisfaction,
      done: isDone(task, dateStr),
      color: store.typeColor(task.typeId),
      typeName: (store.typeById(task.typeId) || {}).name || "其他",
    };
  }

  function occurrencesOn(dateStr, opts) {
    const includeHidden = opts && opts.includeHidden;
    const out = [];
    store.state.tasks.forEach((task) => {
      if (!includeHidden && store.state.settings.hiddenTypes.includes(task.typeId)) return;
      if (!isOccurrenceOn(task, dateStr)) return;
      const ex = task.mode === "long" && task.exceptions ? task.exceptions[dateStr] : null;
      out.push({
        task,
        date: dateStr,
        startMin: ex && ex.start ? hmToMin(ex.start) : hmToMin(task.start),
        endMin: ex && ex.end ? hmToMin(ex.end) : hmToMin(task.end),
        title: ex && ex.title !== undefined ? ex.title : task.title,
        location: ex && ex.location !== undefined ? ex.location : task.location,
        notes: ex && ex.notes !== undefined ? ex.notes : task.notes,
        subtasks: ex && Array.isArray(ex.subtasks) ? ex.subtasks : task.subtasks,
        feeling: ex && ex.feeling !== undefined ? ex.feeling : task.feeling,
        satisfaction: ex && ex.satisfaction !== undefined ? ex.satisfaction : task.satisfaction,
        done: isDone(task, dateStr),
        color: store.typeColor(task.typeId),
        typeName: (store.typeById(task.typeId) || {}).name || "其他",
      });
    });
    out.sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);
    return out;
  }

  function occurrencesBetween(startDate, endDate, opts) {
    const out = [];
    const days = diffDays(startDate, endDate);
    for (let i = 0; i <= days && i < 400; i++) {
      const d = addDays(startDate, i);
      const list = occurrencesOn(ymd(d), opts);
      list.forEach((o) => out.push(o));
    }
    return out;
  }

  function occurrencesOfTask(task, fromStr, toStr) {
    const from = parseYMD(fromStr);
    const to = parseYMD(toStr);
    if (!from || !to) return [];
    const out = [];
    const total = diffDays(from, to);
    for (let i = 0; i <= total && i < 1500; i++) {
      const ds = ymd(addDays(from, i));
      if (isOccurrenceOn(task, ds)) out.push(ds);
    }
    return out;
  }

  function taskProgress(task, untilStr) {
    if (task.mode === "once") {
      return { done: task.done ? 1 : 0, total: 1, percent: task.done ? 100 : 0 };
    }
    const end = task.endDate && task.endDate < (untilStr || todayStr()) ? task.endDate : (untilStr || todayStr());
    const dates = occurrencesOfTask(task, task.date, end);
    const done = dates.filter((d) => isDone(task, d)).length;
    return {
      done,
      total: dates.length,
      percent: dates.length ? Math.round((done / dates.length) * 100) : 0,
    };
  }

  /* ------------------------------------------------------------------ *
   * 周次文本
   * ------------------------------------------------------------------ */

  function parseWeeksText(text) {
    if (!text) return [];
    let s = String(text).trim().replace(/[（(]/g, "").replace(/[）)]/g, "").replace(/周/g, "");
    if (!s) return [];
    let odd = false;
    let even = false;
    if (/单/.test(s)) { odd = true; s = s.replace(/单/g, ""); }
    if (/双/.test(s)) { even = true; s = s.replace(/双/g, ""); }
    const set = new Set();
    s.split(/[,，、;；\s]+/).filter(Boolean).forEach((part) => {
      const range = /^(\d{1,2})\s*[-–~至]\s*(\d{1,2})$/.exec(part);
      if (range) {
        for (let i = +range[1]; i <= +range[2] && i <= 60; i++) set.add(i);
      } else if (/^\d{1,2}$/.test(part)) {
        set.add(+part);
      }
    });
    return [...set]
      .filter((n) => n >= 1 && n <= 60 && (!odd || n % 2 === 1) && (!even || n % 2 === 0))
      .sort((a, b) => a - b);
  }

  function weeksText(weeks) {
    if (!Array.isArray(weeks) || !weeks.length) return "";
    const sorted = [...new Set(weeks)].sort((a, b) => a - b);
    const allOdd = sorted.every((n) => n % 2 === 1);
    const allEven = sorted.every((n) => n % 2 === 0);
    if ((allOdd || allEven) && sorted.length >= 3 && sorted[sorted.length - 1] - sorted[0] === (sorted.length - 1) * 2) {
      return `${sorted[0]}-${sorted[sorted.length - 1]}${allOdd ? "单" : "双"}周`;
    }
    const ranges = [];
    let start = sorted[0];
    let prev = sorted[0];
    for (let i = 1; i <= sorted.length; i++) {
      const n = sorted[i];
      if (n === prev + 1) { prev = n; continue; }
      ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
      start = prev = n;
    }
    return ranges.join(",") + "周";
  }

  /* ------------------------------------------------------------------ *
   * 视图范围
   * ------------------------------------------------------------------ */

  function viewRange(view, anchor) {
    if (view === "day") return { start: anchor, end: anchor, days: 1, dates: [anchor] };
    if (view === "3day") return { start: anchor, end: addDays(anchor, 2), days: 3, dates: [anchor, addDays(anchor, 1), addDays(anchor, 2)] };
    if (view === "week") {
      const start = startOfWeek(anchor);
      return { start, end: addDays(start, 6), days: 7, dates: Array.from({ length: 7 }, (_, i) => addDays(start, i)) };
    }
    const first = startOfWeek(startOfMonth(anchor));
    const last = endOfWeek(endOfMonth(anchor));
    const dates = [];
    for (let d = first; diffDays(first, d) <= 42; d = addDays(d, 1)) {
      dates.push(d);
      if (ymd(d) === ymd(last)) break;
    }
    if (dates.length < 35) {
      let d = addDays(first, dates.length);
      while (dates.length < 35) { dates.push(d); d = addDays(d, 1); }
    }
    return { start: first, end: dates[dates.length - 1], days: dates.length, dates };
  }

  function shiftAnchor(view, anchor, dir) {
    if (view === "day") return addDays(anchor, dir);
    if (view === "3day") return addDays(anchor, dir * 3);
    if (view === "week") return addDays(anchor, dir * 7);
    return addMonths(anchor, dir);
  }

  function rangeTitle(view, anchor) {
    if (view === "day") return cnDate(anchor) === cnDate(today()) ? `今天 · ${cnDate(anchor)}` : `${cnDate(anchor)} ${cnWeekday(anchor)}`;
    if (view === "3day") {
      const r = viewRange(view, anchor);
      return `${cnDate(r.start)} – ${cnDate(r.end)}`;
    }
    if (view === "week") {
      const r = viewRange(view, anchor);
      return `${cnDate(r.start)} – ${cnDate(r.end)}`;
    }
    return `${anchor.getFullYear()}年${anchor.getMonth() + 1}月`;
  }

  function rangeSub(view, anchor) {
    if (view === "day") {
      const s = semesterInfo(ymd(anchor));
      return `${anchor.getFullYear()} · ${cnWeekday(anchor)}${s.label ? " · " + s.label : ""}`;
    }
    if (view === "3day") {
      const r = viewRange(view, anchor);
      return `${cnWeekday(r.start)} – ${cnWeekday(r.end)}${semesterInfo(ymd(anchor)).label ? " · " + semesterInfo(ymd(anchor)).label : ""}`;
    }
    if (view === "week") {
      const s = semesterInfo(ymd(anchor));
      return `${cnWeekday(anchor)}${s.label ? " · " + s.label : ""}${s.known ? ` / 共 ${s.total} 周` : ""}`;
    }
    const s = semesterInfo(ymd(anchor));
    return s.label ? `${s.label} · 共 ${s.total} 周` : "学期未设置";
  }

  /* ------------------------------------------------------------------ *
   * 导出 / 导入数据
   * ------------------------------------------------------------------ */

  function exportData() {
    return {
      app: "小阳计划桌",
      version: 1,
      exportedAt: new Date().toISOString(),
      types: store.state.types,
      tasks: store.state.tasks,
      anniversaries: store.state.anniversaries,
      diaries: store.state.diaries,
      settings: store.state.settings,
    };
  }

  function importData(payload) {
    if (!payload || typeof payload !== "object" || !Array.isArray(payload.tasks)) {
      throw new Error("备份文件格式不正确：缺少 tasks 列表。");
    }
    const incoming = store.normalize({
      version: 1,
      types: Array.isArray(payload.types) ? payload.types : DEFAULT_TYPES,
      tasks: payload.tasks,
      anniversaries: Array.isArray(payload.anniversaries) ? payload.anniversaries : [],
      diaries: payload.diaries && typeof payload.diaries === "object" ? payload.diaries : {},
      settings: Object.assign({}, store.state.settings, payload.settings || {}),
    });
    store.state.types = incoming.types;
    store.state.tasks = incoming.tasks;
    store.state.anniversaries = incoming.anniversaries;
    store.state.diaries = incoming.diaries;
    store.state.settings = incoming.settings;
    store.save();
    return { tasks: incoming.tasks.length, anniversaries: incoming.anniversaries.length };
  }

  /* ------------------------------------------------------------------ *
   * 对外
   * ------------------------------------------------------------------ */

  XY.util = {
    DOW_CN, pad, ymd, parseYMD, today, todayStr, addDays, addMonths, diffDays, dow,
    startOfWeek, endOfWeek, startOfMonth, endOfMonth, daysInMonth,
    hmToMin, minToHM, humanTime, clock, cnDate, cnDateFull, cnWeekday, relativeDay,
    uid, escapeHTML, clamp, debounce, TYPE_PALETTE,
  };

  XY.store = store;
  XY.classifyTask = classifyTask;
  XY.model = {
    defaultTask, normalizeTask, isOccurrenceOn, isDone, occurrenceOn, occurrencesOn,
    classifyTask, normalizeDiary, DIARY_FEELINGS, TASK_FEELINGS,
    occurrencesBetween, occurrencesOfTask, taskProgress, parseWeeksText, weeksText,
    viewRange, shiftAnchor, rangeTitle, rangeSub, semesterWeek, semesterInfo,
    defaultSemesterStart, exportData, importData,
    normalizeAnniversary, anniversaryOn, nextAnniversaryDate,
  };

  // 延迟到首次使用时再读取，避免脚本顺序问题
  XY.bootStore = function () {
    store.load();
    return store.state;
  };
})();
