import { refreshInjection } from './inject.js';
import { renderFloatPanel } from './panel.js';
import { currentScene } from './scene.js';
import { getData, getSettings, saveData } from './storage.js';
import { getAiFloors } from './tavern.js';
import { checkTimelineFirewall } from './timeline.js';

/**
 * 把各种写法的日期统一成 {min, max} 两个 "YYYY-MM-DD" 字符串(该写法可能覆盖的最早/最晚一天)。
 * 只写年份 → 全年; 只写到月 → 整月。认不出来返回 null。defYear 用于"8月30日"这种省略年份的写法。
 */
export const HSIM_MONTHS = {
  janvier: 1, january: 1, jan: 1, 'février': 2, fevrier: 2, february: 2, feb: 2, mars: 3, march: 3, mar: 3,
  avril: 4, april: 4, apr: 4, mai: 5, may: 5, juin: 6, june: 6, jun: 6, juillet: 7, july: 7, jul: 7,
  'août': 8, aout: 8, august: 8, aug: 8, septembre: 9, september: 9, sept: 9, sep: 9, octobre: 10, october: 10, oct: 10,
  novembre: 11, november: 11, nov: 11, 'décembre': 12, decembre: 12, december: 12, dec: 12,
};

export function hsimCnToDigits(str) {
  const D = { '〇': 0, '○': 0, '零': 0, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 };
  let t = String(str).replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
  t = t.replace(/([〇○零一二三四五六七八九]{4})(?=\s*年)/g, m => [...m].map(c => D[c]).join(''));
  t = t.replace(/([一二三]?十[一二三四五六七八九]?|[一二三四五六七八九])(?=\s*[月日号])/g, m => {
    if (!m.includes('十')) return String(D[m]);
    const [a, b] = m.split('十');
    return String((a ? D[a] : 1) * 10 + (b ? D[b] : 0));
  });
  return t;
}

export function parseDateRange(raw, defYear) {
  if (!raw) return null;
  const t = hsimCnToDigits(raw).trim();
  const p2 = (n) => String(n).padStart(2, '0');
  const dim = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  const day = (y, m, d) => `${y}-${p2(m)}-${p2(d)}`;
  const mk = (y, m, d) => {
    y = +y;
    if (!m) return { min: `${y}-01-01`, max: `${y}-12-31` };
    m = +m;
    if (m < 1 || m > 12) return null;
    if (!d) return { min: day(y, m, 1), max: day(y, m, dim(y, m)) };
    d = +d;
    if (d < 1 || d > dim(y, m)) return null;
    return { min: day(y, m, d), max: day(y, m, d) };
  };
  const cnTail = (y, m, d, part) => {
    if (d) return mk(y, m, d);
    const whole = mk(y, m);
    if (!whole || !part) return whole;
    if (/上旬|初/.test(part)) return { min: day(y, +m, 1), max: day(y, +m, 10) };
    if (/中/.test(part)) return { min: day(y, +m, 11), max: day(y, +m, 20) };
    return { min: day(y, +m, 21), max: whole.max };
  };
  let m = t.match(/(?:^|\D)(1\d{3}|20\d{2})\s*[-\/.]\s*(\d{1,2})(?:\s*[-\/.]\s*(\d{1,2}))?(?!\d)/);
  if (m) { const r = mk(m[1], m[2], m[3]) || mk(m[1], m[2]); if (r) return r; }
  m = t.match(/(1\d{3}|20\d{2})\s*年\s*(\d{1,2})\s*月(?:\s*(\d{1,2})\s*[日号]?|\s*(上旬|中旬|下旬|初|中|底|末))?/);
  if (m) { const r = cnTail(m[1], m[2], m[3], m[4]); if (r) return r; }
  m = t.match(/(1\d{3}|20\d{2})\s*年?\s*(初|年初|春|夏|秋|冬|底|末|年底|年末|上半年|下半年)/);
  if (m) {
    const y = +m[1], k = m[2];
    if (/初/.test(k)) return { min: day(y, 1, 1), max: day(y, 2, dim(y, 2)) };
    if (/底|末/.test(k)) return { min: day(y, 11, 1), max: day(y, 12, 31) };
    if (k === '春') return { min: day(y, 3, 1), max: day(y, 5, 31) };
    if (k === '夏') return { min: day(y, 6, 1), max: day(y, 8, 31) };
    if (k === '秋') return { min: day(y, 9, 1), max: day(y, 11, 30) };
    if (k === '冬') return { min: day(y, 1, 1), max: day(y + 1, 2, 28) }; // 年头年尾都可能叫"冬", 范围放宽
    if (k === '上半年') return { min: day(y, 1, 1), max: day(y, 6, 30) };
    return { min: day(y, 7, 1), max: day(y, 12, 31) };
  }
  const low = t.toLowerCase();
  m = low.match(/(?:(\d{1,2})(?:er|st|nd|rd|th)?\s+)?([a-zéûô]{3,})\.?\s+(1\d{3}|20\d{2})/);
  if (m && HSIM_MONTHS[m[2]]) { const r = mk(m[3], HSIM_MONTHS[m[2]], m[1]); if (r) return r; }
  m = low.match(/([a-zéûô]{3,})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(1\d{3}|20\d{2})/);
  if (m && HSIM_MONTHS[m[1]]) { const r = mk(m[3], HSIM_MONTHS[m[1]], m[2]); if (r) return r; }
  m = t.match(/(?:^|\D)(1\d{3}|20\d{2})(?!\d)/);
  if (m) return mk(m[1]);
  if (defYear) {
    m = t.match(/(\d{1,2})\s*月(?:\s*(\d{1,2})\s*[日号]?|\s*(上旬|中旬|下旬|初|中|底|末))?/);
    if (m) return cnTail(defYear, m[1], m[2], m[3]);
  }
  return null;
}

/** 存储用的统一写法: 能精确到日/月/年就写成 ISO; 只有"上旬/春天"这类范围时保留原文(比较时会再解析) */
export function normalizeDateText(raw, defYear) {
  const r = parseDateRange(raw, defYear);
  if (!r) return '';
  if (r.min === r.max) return r.min;
  const y = r.min.slice(0, 4), ym = r.min.slice(0, 7);
  const same = (a) => { const q = parseDateRange(a); return q.min === r.min && q.max === r.max; };
  if (same(ym)) return ym;
  if (same(y)) return y;
  return /\d{4}/.test(hsimCnToDigits(raw)) ? String(raw).trim() : `${defYear}年${String(raw).trim()}`;
}

/** 'past' 肯定已发生 / 'future' 肯定还没发生 / 'unsure' 日期太粗, 判断不了 */
export function compareToAnchor(d, a) {
  const spanDays = (Date.parse(a.max) - Date.parse(a.min)) / 864e5;
  if (d.max < a.min || (spanDays <= 31 && d.max <= a.max)) return 'past';
  if (d.min > a.max) return 'future';
  return 'unsure';
}

/**
 * 按当前故事时间把"已经发生/尚未发生"重新分一遍, 面板、世界书、到期提醒共用这一份逻辑。
 * 日期判断不了的条目保持生成时的归类; 若故事时间早于生成时的基准时间, 则按"尚未发生"处理。
 */
export function bucketTimeline(f, currentDate) {
  const asOf = parseDateRange(f.not_yet_as_of);
  const anchor = parseDateRange(currentDate) || asOf;
  const seen = new Set();
  const all = [];
  for (const [origin, list] of [['past', f.past], ['not_yet', f.not_yet]]) {
    for (const it of dedupeTimelineItems(list || [])) {
      const k = String(it.content || '').trim().toLowerCase().replace(/[\s，,。.、；;！!？?"'"'()（）]/g, '');
      if (seen.has(k)) continue;
      seen.add(k);
      all.push({ it, origin, d: parseDateRange(it.date) });
    }
  }
  const past = [], future = [];
  for (const x of all) {
    let st = (anchor && x.d) ? compareToAnchor(x.d, anchor) : 'unsure';
    if (st === 'unsure') {
      const trust = x.origin === 'past' && !(anchor && asOf && anchor.max < asOf.min);
      st = trust ? 'past' : 'future';
      if (st === 'future') x.it = Object.assign({}, x.it, { unsure: true });
    }
    (st === 'past' ? past : future).push(x);
  }
  const key = (x) => (x.d ? x.d.min : '9999');
  const sort = (l) => l.sort((a, b) => key(a).localeCompare(key(b)));
  sort(past); sort(future);
  let recentStart = '';
  if (anchor) recentStart = `${+anchor.min.slice(0, 4) - 1}${anchor.min.slice(4)}`;
  return {
    past: past.map(x => x.it),
    future: future.map(x => x.it),
    recent: recentStart ? past.filter(x => x.d && x.d.min >= recentStart).map(x => x.it) : [],
    recentStart: recentStart.slice(0, 7),
    anchorText: anchor ? (parseDateRange(currentDate) ? currentDate : f.not_yet_as_of) : '',
  };
}

// 柏宝书的时间有时已经变成网页样式存进楼层: <div class="bbs-time bbs-end">1889/8/27 12:45</div>
const BBS_HTML = /<(\w+)[^>]*class\s*=\s*["'][^"']*\bbbs-(?:start|end)\b[^"']*["'][^>]*>([\s\S]*?)<\/\1>/gi;

/**
 * 只留下楼层里真正发生的剧情正文。预设附带的思考、修改意见、选项、伏笔、状态栏、注释都不是剧情,
 * 其中的"下一步选项"更是还没发生的事, 不能送给 AI 当事实。
 */
export function extractStoryText(message) {
  let t = String(message || '')
    .replace(/<(think|thinking|cot|analysis)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(BBS_HTML, '');
  const contents = [...t.matchAll(/<content\b[^>]*>([\s\S]*?)<\/content>/gi)].map(m => m[1]).filter(x => x.trim());
  if (contents.length) t = contents.join('\n');
  else {
    const a = t.search(/<bbs_start\b/i), b = t.search(/<bbs_end\b/i);
    if (a >= 0 && b > a) t = t.slice(a, b);
  }
  return t
    .replace(/<(pre|sys_status|seeds|branches|disclaimer|finish|details|角色状态|status|options|bbs_items|bbs_vars)(?=[\s>])[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<bbs_(start|end)\b[^>]*>[\s\S]*?<\/bbs_\1>/gi, '')
    .replace(/<\/?content\b[^>]*>/gi, '')
    .replace(/^\s*\.bbs-time\{[^\n]*\}(?=\s*\d|\s*$)/gm, '') // 样式标签丢了、只剩代码的情况
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * 找出一层楼里标明的故事时间, 按出现顺序返回候选。只认两种明确的标记:
 *   1. 柏宝书的 <bbs_start>/<bbs_end> 标签(以结束时间为准)
 *   2. 单独成行的时间栏, 如 ### 【 1889年08月27日 周二 12:15 】——必须有年月日, 并带星期或时刻
 * 正文句子、引用块、代码块里的日期(作品、书信、报头、告示)一律不认。
 */
export function findFloorTimes(message) {
  const text = String(message || '')
    .replace(/<(think|thinking|cot|analysis)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/```[\s\S]*?(```|$)/g, '');
  const clock = (t) => { const m = String(t).match(/(\d{1,2})\s*[:：]\s*(\d{2})/); return m && +m[1] < 24 ? `${m[1].padStart(2, '0')}:${m[2]}` : ''; };
  for (const tag of ['bbs_end', 'bbs_start']) {
    const all = [...text.matchAll(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'gi'))];
    const raw = all.length ? all[all.length - 1][1].trim() : '';
    if (raw && parseDateRange(raw)) return [{ date: normalizeDateText(raw), time: clock(raw), source: 'bbs', raw }];
  }
  const html = [...text.matchAll(BBS_HTML)].map(m => m[2].replace(/<[^>]*>/g, '').trim()).filter(x => parseDateRange(x));
  if (html.length) { const raw = html[html.length - 1]; return [{ date: normalizeDateText(raw), time: clock(raw), source: 'bbs', raw }]; }
  const out = [];
  for (const line of extractStoryText(text).split('\n')) {
    const m = line.match(/^[\s#*_]*[【\[〔]\s*([^】\]〕]{6,60})[】\]〕][\s*_]*$/);
    if (!m) continue;
    const raw = m[1].trim(), t = hsimCnToDigits(raw);
    if (!/^\D{0,6}\d{4}\s*(年|[-\/.])\s*\d{1,2}\s*(月|[-\/.])\s*\d{1,2}/.test(t)) continue;
    if (!/周[一二三四五六日天]|星期|礼拜|\d{1,2}\s*[:：]\s*\d{2}/.test(raw)) continue;
    const r = parseDateRange(raw);
    if (r && r.min === r.max) out.push({ date: r.min, time: clock(raw), source: 'header', raw });
  }
  // 标签丢了、只剩时间本身: 必须整行就是"年/月/日 时:分", 正文里这样的行不会是书信或报头日期
  const bare = extractStoryText(text).split('\n').map(x => x.trim()).filter(x => /^\d{4}\/\d{1,2}\/\d{1,2}\s+\d{1,2}:\d{2}$/.test(x));
  if (bare.length) { const raw = bare[bare.length - 1]; out.push({ date: normalizeDateText(raw), time: clock(raw), source: 'header', raw }); }
  return out;
}

/**
 * 从头扫到最新一层, 得到当前故事时间。时间栏突然往后跳一年以上、或倒退一个月以上时, 先当成作品里的日期忽略;
 * 如果接下来的楼层也都是这个新时间, 说明剧情真的跳了, 再采用。
 */
export function computeStoryTime(floors) {
  let cur = null, pending = null, skipped = '';
  const days = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;
  const dayOf = (d) => parseDateRange(d).min;
  const near = (a, b) => { const n = days(dayOf(a), dayOf(b)); return n >= -31 && n <= 366; };
  for (const m of floors) {
    let floorPending = null;
    for (const c of findFloorTimes(m.message)) {
      const hit = Object.assign({ floor: m.message_id }, c);
      if (c.source === 'bbs' || !cur || near(cur.date, c.date)) { cur = hit; pending = null; floorPending = null; skipped = ''; }
      else if (pending && near(pending.date, c.date)) { cur = hit; pending = null; floorPending = null; skipped = ''; }
      else { floorPending = floorPending || hit; skipped = c.raw; }
    }
    if (floorPending) pending = floorPending;
  }
  return cur ? Object.assign({}, cur, { skipped }) : null;
}

/** 把楼层时间写进 data, 返回是否有变化。楼层里没有任何时间标记时不动原来的值。 */
export async function applyFloorTime(data, s) {
  if (!s.followFloorTime) return false;
  const t = computeStoryTime(await getAiFloors());
  if (!t) return false;
  const patch = { currentDate: t.date, currentTime: t.time, dateFloor: t.floor, dateSource: t.source, dateSkipped: t.skipped };
  const changed = Object.keys(patch).some(k => (data[k] ?? '') !== patch[k]);
  Object.assign(data, patch);
  return changed;
}

let lastScene = ''; // 换了在场的人也要刷新面板

/** 只更新时间(不调用 AI): 每次来新楼层、重刷、删楼、编辑、切换聊天后都会跑 */
export async function followStoryTime({ forceSync = false } = {}) {
  const s = await getSettings();
  const data = await getData();
  const before = data.currentDate;
  const changed = await applyFloorTime(data, s);
  if (changed) await saveData(data);
  if (forceSync) await refreshInjection(data);
  else if (data.currentDate !== before && Object.keys(data.figures).length) await refreshInjection(data);
  const sc = currentScene(), key = JSON.stringify([sc.known, sc.names]);
  if (changed || forceSync || key !== lastScene) await renderFloatPanel();
  lastScene = key;
  if (data.currentDate !== before) checkTimelineFirewall(data);
}

/**
 * 显示/同步世界书之前的最后一道排重保险: 哪怕存进去的数据本身已经有跨列表重复
 * (比如用旧版本生成的、mergeNotYet 修复之前的存量数据), 拼起来渲染前再筛一遍,
 * 保留先出现的那条, 按"去掉标点空格后的内容"判重。
 */
export function dedupeTimelineItems(list) {
  const seen = new Set();
  const key = (s) => String(s || '').trim().toLowerCase().replace(/[\s，,。.、；;！!？?"'"'()（）]/g, '');
  return (list || []).filter(it => {
    const k = key(it && it.content);
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
