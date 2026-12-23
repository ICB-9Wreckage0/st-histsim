import { getPersonas, isPersonaFigure, ownerOf } from './personas.js';
import { chatComplete } from './api.js';
import { refreshInjection } from './inject.js';
import { sanitizeJsonString, scanObjects } from './json.js';
import { busy } from './main.js';
import { renderFloatPanel } from './panel.js';
import { currentScene, presentFigures } from './scene.js';
import { getData, getSettings, saveData } from './storage.js';
import { ctx, getAiFloors, getChatKey } from './tavern.js';
import { compareToAnchor, extractStoryText, normalizeDateText, parseDateRange } from './time.js';

/**
 * 与 buildStatePrompt 相反: 这里故意要求 AI 使用自己已知的真实史料,
 * 而不是只依据剧情文本。一次调用同时生成两份清单:
 *   past_items  = 截至"当前故事时间点"为止, 已经发生/已经形成的重要事项(可以安全展示, 不算剧透)
 *   future_items = 该时间点之后才发生/形成的(即"时间禁区", 防止游玩时提前用到)
 * 两类各自再分 event(事件/作品/经历) 和 habit(性格癖好/习惯) 两种。
 */
export function buildNotYetPrompt(name, asOf) {
  const sys = [
    '你是一个历史资料助手。请搜索/调用你已知的、关于指定历史人物的真实生平资料，围绕一个"当前故事时间点"，把这个人物的经历分成"已经发生"和"尚未发生"两部分。',
    '给定人物姓名和当前故事时间点，请分别列出:',
    'A) past_items(已经发生, 截至该时间点含当前月份为止): 分两个密度写——',
    '  A1) 概览层: 该人物此时已经完成的代表作品、去过的重要地点/旅居经历、重要人生事件(恋爱、婚姻、师承等)、身份地位变化，以及此时已经表现出的性格癖好/怪癖/习惯性动作/口头禅。可以跨度较大的时间段概括(比如"1889-1892年沉迷于xxx")。',
    '  A2) 最近一年精写层(重点，不能省略): 把"当前故事时间点"往前推 12 个月这段时间, 单独、密集地写成好几条具体条目, 不能只用一条笼统概括带过。每条都要具体到某一个月发生的某一件具体的事, 有明确的因果/细节(比如不能只写"这一年沉迷神秘主义", 而要写清楚"某月因为什么原因加入了什么组织"、"某月因为什么冲突又跟谁决裂了", 每一个关键节点分开单独列一条, 哪怕在同一年内)。这部分条目数量应该明显多于A1概览层。',
    'B) future_items(尚未发生, 该时间点之后才会发生/形成): 之后才会完成/发表的代表作品、之后才会发生的重要人生事件(恋爱、婚姻、疾病、死亡等)、身份地位变化、思想或立场的转变，以及此时尚未表现出、要到更晚才会有的性格癖好/怪癖/习惯性动作/口头禅。',
    '每条都用 type 标注是 "event"(事件/作品/经历/地点) 还是 "habit"(性格癖好/怪癖/习惯)。',
    'change_type 字段(只给 event 类条目用, 可选): 如果这条事件代表这个人物的创作风格/创作理念、财富状况、爱好、居所/搬迁 发生了实质性的转折/改变(不是渐进的小波动, 而是能明确指出"从什么变成了什么"的转折点), 就把 change_type 填成对应类别之一: "style"(创作风格) / "philosophy"(创作理念或思想) / "finance"(财富状况) / "hobby"(爱好) / "residence"(居所/搬迁) / "other"(其它类型的重大转折); 不构成转折的普通事件, change_type 留空或不填。',
    '- 凡是填了 change_type 的条目, content 里必须明确写清楚"转变前是什么样、转变后变成什么样、是什么具体事件触发了这次转变", 不能只描述转变后的状态。',
    'type 为 habit 的条目额外要求(这是重点，怪癖不是一句话贴标签，而要有据可查的起止时间):',
    '- 具体到"这个怪癖" (例如"只吃白色食物"、"随身携带并囤积雨伞"、"永远穿着几乎一样的灰色天鹅绒西装")，不要写成笼统的性格描述(比如不要只写"古怪"、"有洁癖")。',
    '- 必须判断这个怪癖大致从什么时候开始表现出来，尽量给出 date(开始时间, YYYY-MM 或 YYYY)。',
    '- 必须判断这个怪癖是"持续到当前时间点仍在继续"、"后来某个时间点就停止了"、还是"一直持续到他生命尽头"，并把这个判断结果放进 until 字段: 仍在持续填 "至今"；后来停止的填停止的大致时间(YYYY-MM 或 YYYY)；伴随终生的可以填 "终生"；如果确实无法判断就留空，不要瞎猜一个"至今"敷衍了事。',
    '- 不要把只出现过一两次的偶然行为当成"怪癖"——怪癖应该是有一定持续性、被史料/传记反复提及的习惯性表现。',
    '要求:',
    '- 每一条都要尽量标注精确到月份的日期，格式 YYYY-MM；这个"尽量精确到月"的要求对所有条目都一样，包括转变时间线和 future_items(时间禁区)。区别只在于月份确实无法确定、只能用 YYYY 年份表示时，要不要在 content 里额外补一句"月份不确定"这句说明文字: A1(概览层普通条目)和 A2(最近一年精写层)需要补这句话; 转变时间线(带 change_type 的条目)和 future_items(时间禁区)不需要特地写这句话——直接用 YYYY 表示就行，不用加这句备注。',
    '- past_items 严格只包含"当前故事时间点"之前及当前月份本身已经发生/已经形成的内容；future_items 严格只包含该时间点之后的内容，两者不要弄混。对于 habit 类条目，用它的"开始时间(date)"来判断该放进 past_items 还是 future_items——只要在当前时间点之前就已经开始表现出来，即使后续持续到当前时间点之后，也算 past_items(它已经"发生"了，只是仍在继续)。',
    '- 如果你对这个人物没有足够可靠的史料(例如完全虚构的人物、或你并不确定其生平细节)，将 reliable 设为 false，并在 note 里简要说明，不要编造具体日期和事件去凑数。这条同样适用于"最近一年精写层"——史料不足以支撑到月份级别细节的话, 宁可条目数量少一些、也不要编造不存在的具体细节。',
    '- 每件事/每个怪癖只能出现一次，不管是在 past_items 还是 future_items 里都不能重复；同一件事不要因为换了个说法就当成两条不同的记录再写一遍。输出前自己检查一遍列表里有没有内容重复或高度相似的条目，有的话只保留一条。',
    '- 语言使用中文。',
    '严格只输出 JSON，格式(event 类条目没有 until 字段, change_type 可选; habit 类条目按上述要求填 until, 没有 change_type):',
    '{"reliable":true,"note":"","as_of":"YYYY-MM","past_items":[{"date":"YYYY-MM","type":"event","change_type":"","content":"..."},{"date":"YYYY-MM","type":"habit","until":"至今/终生/YYYY-MM/留空","content":"..."}],"future_items":[{"date":"YYYY-MM","type":"event","change_type":"","content":"..."},{"date":"YYYY-MM","type":"habit","until":"至今/终生/YYYY-MM/留空","content":"..."}]}',
  ].join('\n');
  const usr = `人物姓名: ${name}\n当前故事时间点(此刻及此刻之前均视为"已发生"): ${asOf}\n请按上述要求分别输出 past_items 和 future_items, 尤其注意 past_items 里"最近一年精写层"要给够密度和月份级细节。如果时间点精确到日，就以当天为界，当月里知道具体日期的条目请写成 YYYY-MM-DD。`;
  return [
    { role: 'system', content: sys },
    { role: 'user', content: usr },
    { role: 'assistant', content: '{"reliable":' },
  ];
}

export function parseNotYetJson(text, fallbackAsOf) {
  let t = String(text || '').trim();
  t = t.replace(/```json/gi, '').replace(/```/g, '');
  t = sanitizeJsonString(t);
  try {
    const obj = JSON.parse(t);
    return {
      reliable: obj.reliable !== false,
      note: obj.note || '',
      as_of: obj.as_of || fallbackAsOf,
      past_items: Array.isArray(obj.past_items) ? obj.past_items.filter(i => i && i.content) : [],
      future_items: Array.isArray(obj.future_items) ? obj.future_items.filter(i => i && i.content)
        : (Array.isArray(obj.items) ? obj.items.filter(i => i && i.content) : []), // 兼容旧版只有 items 字段的情况
    };
  } catch (e) { /* 落到鲁棒提取 */ }
  const pastKey = t.indexOf('"past_items"');
  const pastArrIdx = t.indexOf('[', pastKey >= 0 ? pastKey : 0);
  const past_items = pastKey >= 0 ? scanObjects(t, pastArrIdx + 1).filter(i => i && i.content) : [];
  const futKey = t.indexOf('"future_items"') >= 0 ? t.indexOf('"future_items"') : t.indexOf('"items"');
  const futArrIdx = t.indexOf('[', futKey >= 0 ? futKey : 0);
  const future_items = futKey >= 0 ? scanObjects(t, futArrIdx + 1).filter(i => i && i.content) : [];
  if (past_items.length || future_items.length) return { reliable: true, note: '', as_of: fallbackAsOf, past_items, future_items };
  throw new Error('时间线JSON解析失败(可能被截断), 原话: ' + String(text).slice(0, 150));
}

export function mergeNotYet(data, name, result) {
  if (!data.figures[name]) {
    data.figures[name] = { timeline: [] };
    if (!data.aliases[name]) data.aliases[name] = [];
  }
  const f = data.figures[name];
  if (f.not_yet_locked) {
    console.warn('[历史模拟器] 跳过写入: 「' + name + '」已锁定');
    return data;
  }
  f.not_yet_reliable = result.reliable;
  f.not_yet_note = result.note || '';
  f.not_yet_as_of = normalizeDateText(result.as_of) || result.as_of || '';
  const normalizeContentKey = (s) => String(s || '').trim().toLowerCase().replace(/[\s，,。.、；;！!？?"'"'()（）]/g, '');
  const clean = (it) => ({
    date: String(it && it.date || '').trim(),
    type: it && it.type === 'habit' ? 'habit' : 'event',
    until: it && it.type === 'habit' ? String(it.until || '').trim() : '',
    change_type: (it && it.type !== 'habit') ? String(it.change_type || '').trim() : '',
    content: String(it && it.content || '').trim(),
  });
  // 去重要跨 past/future 两个列表一起做: AI 偶尔会把同一件事(尤其是"从某时起持续至今"这种)
  // 同时塞进两个列表, 只在各自列表内部去重是抓不到的。这里先各自清洗, 再合并成一个池子,
  // 按"去掉标点空格后的内容"统一判重, 谁先出现(past 优先处理)就保留谁, 最后再按原始归属拆回去。
  const seen = new Set();
  const pastClean = (result.past_items || []).map(clean).filter(it => it.content);
  const futureClean = (result.future_items || []).map(clean).filter(it => it.content);
  const dedupe = (list) => list.filter(it => {
    const key = normalizeContentKey(it.content);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const byDate = (a, b) => (a.date || '').localeCompare(b.date || '');
  f.past = dedupe(pastClean).sort(byDate);
  f.not_yet = dedupe(futureClean).sort(byDate);
  return data;
}

export const AUTO_TL_PER_ROUND = 3;

// 一次最多补几个人, 避免一下子发太多请求
export const AUTO_TL_MAX_TRIES = 2;

// 请求失败最多自动重试几次, 之后留给手动
export function needsAutoTimeline(name, f, aliases, anchor) {
  if (f.not_yet_locked || f.not_yet_reliable === false) return false;
  let me = '';
  try { me = String(ctx().name1 || '').trim(); } catch (e) {}
  if (me && [name, ...(aliases || [])].includes(me)) return false; // 主角自己没有史料
  const has = (f.past || []).length || (f.not_yet || []).length;
  const tries = (f.auto_tl && f.auto_tl.tries) || 0;
  if (!has) return tries < AUTO_TL_MAX_TRIES;
  // 剧情比生成时又过了一年以上: "最近一年"已经过期, 重新生成一次
  const asOf = parseDateRange(f.not_yet_as_of);
  return !!asOf && (Date.parse(anchor.min) - Date.parse(asOf.max)) / 864e5 > 365 && tries < AUTO_TL_MAX_TRIES;
}

export let autoTlBusy = false;

export async function autoFillTimelines() {
  const s = await getSettings();
  if (!s.enabled || !s.autoTimeline || autoTlBusy || busy) return;
  const data = await getData();
  const anchor = parseDateRange(data.currentDate);
  if (!anchor) return; // 还不知道故事时间, 分不出已发生和未发生
  const recent = (await getAiFloors()).slice(-Math.max(5, s.interval)).map(m => extractStoryText(m.message)).join('\n');
  const personas = await getPersonas();
  const scene = currentScene();
  const here = scene.known ? presentFigures(data, scene.names) : null; // 只给在场的人补, 省请求
  const todo = Object.entries(data.figures)
    .filter(([n]) => !isPersonaFigure(personas, n) && !personas.some(p => ownerOf(p) === n))
    .filter(([n, f]) => needsAutoTimeline(n, f, data.aliases[n], anchor))
    .filter(([n]) => (here ? here.includes(n) : [n, ...(data.aliases[n] || [])].some(k => k && recent.includes(k))))
    .slice(0, AUTO_TL_PER_ROUND).map(([n]) => n);
  if (!todo.length) return;
  autoTlBusy = true;
  const chatKey = getChatKey();
  const ok = [];
  try {
    for (const name of todo) {
      const asOf = data.currentDate;
      let parsed = null;
      try {
        parsed = parseNotYetJson(await chatComplete(buildNotYetPrompt(name, asOf)), asOf);
        parsed.as_of = asOf;
      } catch (e) {
        console.warn('[历史模拟器] 自动生成时间线失败', name, e && e.message);
      }
      if (getChatKey() !== chatKey) return;
      const d = await getData();
      const f = d.figures[name];
      if (!f || f.not_yet_locked) continue;
      if (parsed) { mergeNotYet(d, name, parsed); delete f.auto_tl; if (parsed.reliable) ok.push(name); }
      else f.auto_tl = { tries: ((f.auto_tl && f.auto_tl.tries) || 0) + 1 };
      await saveData(d);
      await refreshInjection(d);
    }
    if (ok.length) toastr.success('已自动补上历史时间线: ' + ok.join('、'));
    await renderFloatPanel();
  } finally {
    autoTlBusy = false;
  }
}

/**
 * 这不是硬拒绝——脚本无法判断"AI这次生成的内容有没有偷偷用到未来的事"，
 * 那需要理解叙事语义，正则/字符串比较做不到。
 * 这里只做能诚实做到的事: 比较"当前故事时间"和每个人物"尚未发生清单"的日期，
 * 如果清单里的日期已经小于等于当前时间，说明这条"锁"可能已经到期，提醒你去核查，
 * 而不是假装自动拦截。
 */
export function checkTimelineFirewall(data) {
  if (!data.currentDate) return;
  const warnings = [];
  const scene = currentScene();
  const here = scene.known ? presentFigures(data, scene.names) : null;
  for (const [name, f] of Object.entries(data.figures || {})) {
    if (!f.not_yet || !f.not_yet.length || (here && !here.includes(name))) continue;
    const anchor = parseDateRange(data.currentDate);
    const due = !anchor ? [] : f.not_yet.filter(it => { const d = parseDateRange(it.date); return d && compareToAnchor(d, anchor) === 'past'; });
    if (due.length) {
      warnings.push(`「${name}」有 ${due.length} 条时间线锁可能已到期(最早: ${due[0].date} ${due[0].content})`);
    }
  }
  if (warnings.length) {
    toastr.warning(`⚠️ 时间线预警 (当前故事时间 ${data.currentDate}):\n` + warnings.join('\n'), '', { timeOut: 10000 });
  }
}
