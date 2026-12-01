/* 小阳计划桌 · 课表导入
   支持三类输入：逐行文本、CSV/TSV 表格、从 Excel 复制的“时间 × 星期”网格。
   每门课会变成一条长期任务（每周重复，可带周次范围，如 1-16 周、单周）。 */
(function () {
  "use strict";

  const XY = (window.XY = window.XY || {});
  const util = XY.util;

  const DEFAULT_SECTIONS = [
    ["08:00", "08:45"], ["08:55", "09:40"],
    ["10:00", "10:45"], ["10:55", "11:40"],
    ["14:00", "14:45"], ["14:55", "15:40"],
    ["16:00", "16:45"], ["16:55", "17:40"],
    ["19:00", "19:45"], ["19:55", "20:40"],
    ["20:50", "21:35"], ["21:45", "22:30"],
  ].map(([start, end]) => ({ start, end }));

  const WD = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7 };
  const WD_EN = { mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6, sun: 7 };

  function weekdayText(v) {
    const s = String(v == null ? "" : v).trim();
    if (!s) return "";
    let m = /(?:周|星期|礼拜)\s*([一二三四五六日天])/.exec(s);
    if (m) return `周${m[1] === "天" ? "日" : m[1]}`;
    m = /\b(mon|tue|wed|thu|fri|sat|sun)/i.exec(s);
    if (m) return "周" + "一二三四五六日"[WD_EN[m[1].toLowerCase()] - 1];
    if (/^[1-7]$/.test(s)) return "周" + "一二三四五六日"[+s - 1];
    if (/^[0-6]$/.test(s)) return "周" + "一二三四五六日"[(((+s + 6) % 7))];
    return s;
  }

  function normalizeText(text) {
    return String(text || "")
      .replace(/^\uFEFF/, "")
      .replace(/\r\n?/g, "\n")
      .replace(/\u3000/g, " ")
      .replace(/[：]/g, ":")
      .replace(/[，、]/g, ",")
      .replace(/[；;]/g, ",")
      .replace(/[－—–~～至]/g, "-")
      .replace(/[（]/g, "(")
      .replace(/[）]/g, ")");
  }

  function clean(v) { return String(v == null ? "" : v).replace(/\s+/g, " ").trim(); }

  /* Excel 复制出来的单元格里可能带换行（且被引号包住），先把引号内的换行并成空格，避免表格行被拆断。 */
  function mergeQuotedLines(text) {
    let out = "";
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === '"') quoted = !quoted;
      if (ch === "\n" && quoted) { out += " "; continue; }
      out += ch;
    }
    return out;
  }

  function extractWeekdays(line) {
    const set = new Set();
    const re = /(?:周|星期|礼拜)\s*([一二三四五六日天])/g;
    let m;
    while ((m = re.exec(line))) set.add(WD[m[1]]);
    const en = /\b(mon|tue|wed|thu|fri|sat|sun)(?:day)?\b/gi;
    while ((m = en.exec(line))) set.add(WD_EN[m[1].toLowerCase()]);
    return [...set].sort((a, b) => a - b);
  }

  function sectionRange(secTimes, a, b) {
    const start = util.hmToMin((secTimes[a - 1] || secTimes[secTimes.length - 1]).start);
    const end = util.hmToMin((secTimes[b - 1] || secTimes[secTimes.length - 1]).end);
    return { startMin: start, endMin: end };
  }

  function extractTime(line, sections) {
    let m = /(\d{1,2}):(\d{2})\s*(?:-|到|至)\s*(\d{1,2}):(\d{2})/.exec(line);
    if (m) {
      return { startMin: +m[1] * 60 + +m[2], endMin: +m[3] * 60 + +m[4], match: m[0], kind: "clock" };
    }
    m = /(\d{1,2})\s*[点时]\s*(\d{1,2})?\s*(?:-|到|至)\s*(\d{1,2})\s*[点时]\s*(\d{1,2})?/.exec(line);
    if (m) {
      return {
        startMin: +m[1] * 60 + (+m[2] || 0),
        endMin: +m[3] * 60 + (+m[4] || 0),
        match: m[0],
        kind: "clock",
      };
    }
    m = /第?\s*(\d{1,2})\s*(?:-|到|至)\s*(\d{1,2})\s*节/.exec(line) || /第\s*(\d{1,2})\s*节/.exec(line);
    if (m) {
      const a = +m[1];
      const b = m[2] ? +m[2] : a;
      const range = sectionRange(sections, a, b);
      return { ...range, match: m[0], kind: "section", sectionLabel: `第${a}-${b}节` };
    }
    return null;
  }

  function parseWeekSpec(spec) {
    const set = new Set();
    String(spec).split(/[,]/).forEach((part) => {
      const m = /^(\d{1,2})\s*-\s*(\d{1,2})$/.exec(part.trim());
      if (m) {
        for (let i = +m[1]; i <= +m[2] && i <= 60; i++) set.add(i);
      } else if (/^\d{1,2}$/.test(part.trim())) {
        set.add(+part.trim());
      }
    });
    return [...set].sort((a, b) => a - b);
  }

  function extractWeeks(line, defaultWeeks) {
    let odd = /单周|\(单\)|单\s*周/.test(line);
    let even = /双周|\(双\)|双\s*周/.test(line);
    const weeks = [];
    const matched = [];
    const re = /(?:第\s*)?(\d{1,2}(?:\s*-\s*\d{1,2})?(?:\s*,\s*\d{1,2}(?:\s*-\s*\d{1,2})?)*)\s*(?:[单双]\s*)?周(?!\s*[一二三四五六日天])/g;
    let m;
    while ((m = re.exec(line))) {
      const nums = parseWeekSpec(m[1]);
      if (nums.length) {
        weeks.push(...nums);
        matched.push(m[0]);
      }
    }
    let weeksFinal = [];
    if (weeks.length) {
      weeksFinal = [...new Set(weeks)].filter((n) => (!odd || n % 2 === 1) && (!even || n % 2 === 0));
    } else if (odd || even) {
      const base = parseWeekSpec(defaultWeeks || "1-16");
      weeksFinal = base.filter((n) => (!odd || n % 2 === 1) && (!even || n % 2 === 0));
    } else {
      weeksFinal = parseWeekSpec(defaultWeeks || "1-16");
    }
    return { weeks: weeksFinal.sort((a, b) => a - b), matched, odd, even };
  }

  function looksLocation(token) {
    if (!token) return false;
    if (/(楼|教室|馆|场|厅|中心|机房|校区|线上|会议|腾讯|钉钉|zoom|classroom|room|lab|building)/i.test(token)) return true;
    if (/^教[一二三四五六七八九十\d]/.test(token)) return true;
    if (/^[A-Za-z]{1,3}\s?-?\s?\d{2,4}[A-Za-z]?$/.test(token)) return true;
    if (/^[一二三四五六七八九十\d]{1,3}号楼/.test(token)) return true;
    return false;
  }

  function classifyParens(parens) {
    let location = "";
    const notes = [];
    parens.forEach((p) => {
      if (!p.trim()) return;
      if (looksLocation(p) && !location) location = p.trim();
      else notes.push(p.trim());
    });
    return { location, notes };
  }

  function splitNameAndPlace(tokens, parens, sections) {
    const parenInfo = classifyParens(parens);
    let location = parenInfo.location;
    const noteParts = [...parenInfo.notes];
    let list = tokens.slice();

    if (!location) {
      for (let i = list.length - 1; i > 0; i--) {
        if (looksLocation(list[i])) {
          location = list.splice(i, 1)[0];
          break;
        }
      }
    }

    list = list.filter((tok) => {
      if (/^(上午|下午|晚上|早|中午|第?\d+节|节次|时间)$/.test(tok)) return false;
      return true;
    });

    const teachers = [];
    list = list.filter((tok) => {
      if (/^(.*?)(老师|教师|教授|讲师)$/.test(tok) && tok.length <= 10) {
        teachers.push(tok);
        return false;
      }
      return true;
    });

    if (!location && list.length === 1) {
      const m = /^(.*?)((?:[A-Za-z]{1,3}|教[一二三四五六七八九十]?)\s?\d{2,4})$/i.exec(list[0]);
      if (m && m[1]) {
        list = [m[1]];
        location = m[2];
      }
    }

    let title = clean(list.join(" "));
    title = title.replace(/^[\d①-⑳]+[.、)）]\s*/, "").trim();
    if (!title) title = "未命名课程";
    const notes = [];
    if (teachers.length) notes.push(teachers.join(" "));
    noteParts.forEach((p) => { if (!notes.includes(p)) notes.push(p); });
    return { title, location, notes: notes.join(" · ") };
  }

  function parseLine(rawLine, opts) {
    const sections = opts.sections && opts.sections.length ? opts.sections : DEFAULT_SECTIONS;
    let line = normalizeText(rawLine).trim();
    if (!line) return { courses: [], warnings: [] };

    const weekdays = extractWeekdays(line);
    const time = extractTime(line, sections);
    const weekInfo = extractWeeks(line, opts.defaultWeeks);
    const warnings = [];

    if (!weekdays.length) {
      return { courses: [], warnings: [`没找到星期：${clean(rawLine).slice(0, 40)}`] };
    }
    if (!time) {
      return { courses: [], warnings: [`没找到上课时间：${clean(rawLine).slice(0, 40)}`] };
    }

    let text = line;
    if (time.match) text = text.replace(time.match, " ");
    text = text.replace(/(?:周|星期|礼拜)\s*[一二三四五六日天]/g, " ");
    weekInfo.matched.forEach((m) => { text = text.replace(m, " "); });
    text = text.replace(/[单双]\s*周|\([单双]\)/g, " ");

    const parens = [];
    text = text.replace(/\(([^()]{1,40})\)/g, (_, p) => {
      parens.push(p.trim());
      return " ";
    });

    const tokens = text
      .split(/[\t,|]+|\s{1,}/)
      .map((t) => t.trim())
      .filter(Boolean);

    const info = splitNameAndPlace(tokens, parens, sections);

    const courses = weekdays.map((wd) => ({
      title: info.title,
      weekday: wd,
      startMin: time.startMin,
      endMin: time.endMin,
      weeks: weekInfo.weeks.slice(),
      location: info.location,
      notes: info.notes,
      sectionLabel: time.sectionLabel || "",
    }));

    return { courses, warnings };
  }

  function splitDelimited(line, delim) {
    const out = [];
    let cur = "";
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (quoted && line[i + 1] === '"') { cur += '"'; i++; }
        else quoted = !quoted;
      } else if (ch === delim && !quoted) {
        out.push(cur);
        cur = "";
      } else {
        cur += ch;
      }
    }
    out.push(cur);
    return out.map((s) => s.trim());
  }

  const FIELD_ALIASES = {
    title: ["课程", "课程名称", "名称", "科目", "course", "name", "title", "subject"],
    weekday: ["星期", "周几", "星期几", "weekday", "day", "周"],
    start: ["开始", "开始时间", "start", "begin"],
    end: ["结束", "结束时间", "end"],
    time: ["时间", "time", "节次", "节", "上课时间"],
    weeks: ["周次", "周数", "weeks", "week", "上课周"],
    location: ["地点", "教室", "上课地点", "location", "room", "place"],
    teacher: ["老师", "教师", "teacher"],
    notes: ["备注", "note", "notes"],
  };

  function pickField(obj, keys, avoid) {
    const entries = Object.keys(obj).map((k) => ({ key: String(k).toLowerCase(), value: obj[k] }));
    for (const key of keys) {
      const exact = entries.find((e) => e.key === key && e.value != null && e.value !== "");
      if (exact) return exact.value;
    }
    for (const key of keys) {
      const found = entries.find((e) => e.key.includes(key) && (!avoid || !avoid.test(e.key)) && e.value != null && e.value !== "");
      if (found) return found.value;
    }
    return "";
  }

  function parseJSONPayload(text, opts) {
    let data = JSON.parse(text);
    if (!Array.isArray(data)) {
      if (Array.isArray(data.courses)) data = data.courses;
      else if (Array.isArray(data.tasks)) data = data.tasks;
      else data = [data];
    }
    const courses = [];
    const warnings = [];
    data.forEach((row, idx) => {
      if (!row || typeof row !== "object") return;
      const title = clean(pickField(row, FIELD_ALIASES.title));
      let wd = clean(pickField(row, FIELD_ALIASES.weekday, /周次|周数/));
      const start = clean(pickField(row, FIELD_ALIASES.start));
      const end = clean(pickField(row, FIELD_ALIASES.end));
      const time = clean(pickField(row, FIELD_ALIASES.time, /开始|结束|start|end/)) || (start && end ? `${start}-${end}` : "");
      let weeks = clean(pickField(row, FIELD_ALIASES.weeks));
      const location = clean(pickField(row, FIELD_ALIASES.location));
      const teacher = clean(pickField(row, FIELD_ALIASES.teacher));
      if (!title) { warnings.push(`第 ${idx + 1} 条缺少课程名称`); return; }
      if (weeks && !/周/.test(weeks)) weeks += "周";
      const line = [title, weekdayText(wd), time, weeks, location, teacher].filter(Boolean).join(" ");
      const result = parseLine(line, opts);
      if (!result.courses.length) warnings.push(`第 ${idx + 1} 条无法识别时间或星期`);
      courses.push(...result.courses);
    });
    return { courses: dedupe(courses), warnings };
  }

  function parseDelimited(lines, opts) {
    const delimiter = lines[0].includes("\t") ? "\t" : ",";
    const rows = lines.map((l) => splitDelimited(l, delimiter));
    const header = rows[0].map((c) => String(c).toLowerCase());
    const hasHeader = header.some((h) => /课程|名称|course|name|科目|subject/.test(h)) &&
      header.some((h) => /星期|周几|时间|节次|weekday|time/.test(h));

    const courses = [];
    const warnings = [];
    if (hasHeader) {
      const findCol = (keys, avoid) => {
        let idx = rows[0].findIndex((cell) => keys.some((k) => String(cell).toLowerCase() === k));
        if (idx >= 0) return idx;
        idx = rows[0].findIndex((cell) => {
          const c = String(cell).toLowerCase();
          return keys.some((k) => c.includes(k)) && (!avoid || !avoid.test(c));
        });
        return idx;
      };
      const cTitle = findCol(FIELD_ALIASES.title);
      const cWeekday = findCol(FIELD_ALIASES.weekday, /周次|周数/);
      const cStart = findCol(FIELD_ALIASES.start);
      const cEnd = findCol(FIELD_ALIASES.end);
      const cTime = findCol(FIELD_ALIASES.time, /开始|结束|start|end/);
      const cWeeks = findCol(FIELD_ALIASES.weeks);
      const cLoc = findCol(FIELD_ALIASES.location);
      const cTeacher = findCol(FIELD_ALIASES.teacher);
      const cNotes = findCol(FIELD_ALIASES.notes);
      rows.slice(1).forEach((row, i) => {
        if (!row.some(Boolean)) return;
        const title = clean(row[cTitle] || "");
        if (!title) return;
        let time = clean(row[cTime] || "");
        const start = clean(cStart >= 0 ? row[cStart] : "");
        const end = clean(cEnd >= 0 ? row[cEnd] : "");
        if (!time && start && end) time = `${start}-${end}`;
        let weeks = clean(cWeeks >= 0 ? row[cWeeks] : "");
        if (weeks && !/周/.test(weeks)) weeks += "周";
        const wd = weekdayText(cWeekday >= 0 ? row[cWeekday] : "");
        const loc = cLoc >= 0 ? clean(row[cLoc] || "") : "";
        const teacher = cTeacher >= 0 ? clean(row[cTeacher] || "") : "";
        const note = cNotes >= 0 ? clean(row[cNotes] || "") : "";
        if (!wd || !time) { warnings.push(`第 ${i + 2} 行缺少星期或时间`); return; }
        const line = [title, wd, time, weeks, loc, teacher, note].filter(Boolean).join(" ");
        const result = parseLine(line, opts);
        if (!result.courses.length) warnings.push(`第 ${i + 2} 行解析失败`);
        courses.push(...result.courses);
      });
    } else {
      rows.forEach((row, i) => {
        if (!row.some(Boolean)) return;
        if (row.length >= 2) {
          const line = row.map((cell) => {
            if (/^[1-7]$/.test(cell)) return weekdayText(cell);
            if (/^\d{1,2}\s*-\s*\d{1,2}$/.test(cell)) return cell + "周";
            return cell;
          }).join(" ");
          const result = parseLine(line, opts);
          if (!result.courses.length) warnings.push(`第 ${i + 1} 行解析失败`);
          courses.push(...result.courses);
        }
      });
    }
    return { courses: dedupe(courses), warnings };
  }

  /* Excel 风格的“时间 × 星期”网格 */
  function parseGrid(lines, opts) {
    const delim = lines.some((l) => l.includes("\t")) ? "\t" : (lines[0].includes(",") ? "," : "");
    if (!delim) return null;
    const rows = lines.map((l) => splitDelimited(l, delim));
    let headerIdx = -1;
    let columns = [];
    for (let i = 0; i < Math.min(rows.length, 4); i++) {
      const found = [];
      rows[i].forEach((cell, idx) => {
        const wd = extractWeekdays(cell);
        if (wd.length === 1) found.push({ idx, weekday: wd[0] });
      });
      if (found.length >= 3) { headerIdx = i; columns = found; break; }
    }
    if (headerIdx < 0) return null;

    const courses = [];
    const warnings = [];
    const timeCol = 0;
    for (let r = headerIdx + 1; r < rows.length; r++) {
      const row = rows[r];
      if (!row || !row.some(Boolean)) continue;
      const timeCell = clean(row[timeCol] || "");
      if (/^(上午|下午|晚上|时间|节次)$/.test(timeCell)) continue;
      if (!timeCell) continue;
      columns.forEach(({ idx, weekday }) => {
        const cell = clean(row[idx] || "");
        if (!cell) return;
        if (/^(无|—|-|\/)$/.test(cell)) return;
        const content = cell.replace(/\n/g, " ");
        const line = `${content} 周${"一二三四五六日"[weekday - 1]} ${timeCell}`;
        const result = parseLine(line, opts);
        if (!result.courses.length) {
          warnings.push(`“${content.slice(0, 18)}” 解析失败`);
        } else {
          courses.push(...result.courses);
        }
      });
    }
    return { courses: dedupe(courses), warnings };
  }

  function dedupe(courses) {
    const seen = new Set();
    return courses.filter((c) => {
      if (!c || !c.title || !c.weekday || !c.weeks || !c.weeks.length) return false;
      const key = [c.title, c.weekday, c.startMin, c.endMin, c.weeks.join(","), c.location].join("|");
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function parse(text, opts) {
    const options = Object.assign({
      defaultWeeks: "1-16",
      sections: DEFAULT_SECTIONS,
      semesterStart: "",
    }, opts || {});
    if (options.sections) {
      options.sections = options.sections.map((s) => ({
        start: typeof s === "string" ? s.split("-")[0] : s.start,
        end: typeof s === "string" ? s.split("-")[1] : s.end,
      }));
    }

    const raw = String(text || "").trim();
    if (!raw) return { courses: [], warnings: [], mode: "empty" };

    if (/^[\[{]/.test(raw)) {
      try {
        const result = parseJSONPayload(normalizeText(raw), options);
        return { ...result, mode: "json" };
      } catch (err) {
        return { courses: [], warnings: ["JSON 格式无法解析：" + err.message], mode: "json" };
      }
    }

    const normalized = mergeQuotedLines(normalizeText(raw));
    const lines = normalized.split("\n").map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return { courses: [], warnings: [], mode: "text" };

    const grid = parseGrid(lines, options);
    if (grid && grid.courses.length) {
      return { ...grid, mode: "grid" };
    }

    const hasDelimiter = lines.some((l) => l.includes("\t") || (l.split(",").length > 2));
    if (hasDelimiter && lines.length > 1) {
      const result = parseDelimited(lines, options);
      if (result.courses.length) return { ...result, mode: "table" };
      if (result.warnings.length) return { ...result, mode: "table" };
    }

    const courses = [];
    const warnings = [];
    lines.forEach((line) => {
      if (/^(课程表|课表|星期|时间|节次|上午|下午|晚上)(\s|$)/.test(line)) return;
      if (/^[,|\t\s]+$/.test(line)) return;
      const result = parseLine(line, options);
      courses.push(...result.courses);
      warnings.push(...result.warnings);
    });

    return { courses: dedupe(courses), warnings, mode: "text" };
  }

  function toTasks(courses, opts) {
    const options = Object.assign({ semesterStart: "", typeId: "course", defaultWeeks: "1-16" }, opts || {});
    const semStart = util.parseYMD(options.semesterStart) || util.parseYMD(XY.store.state.settings.semesterStart);
    const semMonday = util.startOfWeek(semStart);
    const tasks = [];
    courses.forEach((c) => {
      const weeks = Array.isArray(c.weeks) && c.weeks.length ? c.weeks : util.parseWeeksText(options.defaultWeeks || "1-16");
      if (!weeks.length) return;
      const firstWeek = Math.min(...weeks);
      const lastWeek = Math.max(...weeks);
      const firstDate = util.addDays(semMonday, (firstWeek - 1) * 7 + (c.weekday - 1));
      const lastDate = util.addDays(semMonday, (lastWeek - 1) * 7 + (c.weekday - 1));
      const task = XY.model.normalizeTask({
        title: c.title,
        typeId: options.typeId || "course",
        mode: "long",
        date: util.ymd(firstDate),
        endDate: util.ymd(lastDate),
        start: util.minToHM(c.startMin),
        end: util.minToHM(c.endMin),
        location: c.location || "",
        notes: c.notes || "",
        repeat: { freq: "weekly", weekdays: [c.weekday], weekNumbers: weeks, weekAnchor: util.ymd(semMonday) },
        demo: false,
      });
      tasks.push(task);
    });
    return tasks;
  }

  XY.importer = {
    DEFAULT_SECTIONS,
    parse,
    parseLine,
    toTasks,
    weekdayText,
    normalizeText,
    looksLocation,
  };
})();
