import { knownForPrompt, personaPromptLines, rollbackKnowledge } from './personas.js';
import { chatComplete } from './api.js';
import { BASE_FIELD_KEYS, CHANGE_TYPE_LABEL, STAGES, STAGE_LABEL, TEMPLATE_FIELD_OPTIONS, getActiveTemplateForFigure, getFieldPrompt } from './constants.js';
import { refreshInjection } from './inject.js';
import { sanitizeJsonString } from './json.js';
import { renderFloatPanel } from './panel.js';
import { castOf, parsePresent, presentFigures, presentInFloors } from './scene.js';
import { getData, getSettings, saveData } from './storage.js';
import { bucketTimeline, extractStoryText } from './time.js';

export const NON_STATE_KEYS = new Set(['past', 'not_yet', 'not_yet_reliable', 'not_yet_note', 'not_yet_as_of', 'not_yet_locked',
  'templatePresetId', 'history', 'history_truncated', 'manual', 'auto_tl']);

export const MAX_STATE_HISTORY = 8;

export function snapshotState(f) {
  const o = {};
  for (const k of Object.keys(f)) if (!NON_STATE_KEYS.has(k)) o[k] = f[k];
  return JSON.parse(JSON.stringify(o));
}

/** 你亲手改过(或重抽)的字段同步进旧快照, 这样之后重刷退回上一版时不会把手动修改冲掉 */
export function keepManualValues(f, patch) {
  f.manual = true;
  for (const h of (f.history || [])) if (h && h.state) Object.assign(h.state, patch);
}

/**
 * 与 buildStatePrompt 不同: 这是灵感重抽, 不依赖剧情文本, 只依据人物已知的基础设定
 * (身份/年龄/所在地/阶段)让AI换一版具体内容, 用于你不满意当前版本、想换个角度看看的场景。
 * 只重新生成"模板"里列出的那些字段, 其余字段(阶段、社交、公众状态等如果没在模板里)不受影响。
 */
export function buildRerollPrompt(name, f, template) {
  const fieldsList = template.map(t => `- ${t.key} (${t.label})`).join('\n');
  const known = template.map(t => `${t.label}: ${f[t.key] || '(无)'}`).join('\n');
  const sys = [
    '你是创作素材灵感生成助手。基于给定人物的基础信息(身份/年龄/所在地/当前阶段)，为指定字段重新生成一版内容。',
    '要求:',
    '- 新内容要与"已有内容"明显不同(不同的具体细节/角度/侧重点)，但要符合人物的身份、所在阶段和已知设定，不能违和。',
    '- 不依赖任何剧情文本，只需要保证内容自洽、具体、有画面感，避免空泛描述。',
    '- 每项控制在35字以内。',
    '- 语言使用中文。',
    '需要重新生成的字段:',
    fieldsList,
    '严格只输出 JSON，key 必须与上面列出的字段名完全一致，格式:',
    '{' + template.map(t => `"${t.key}":"新内容"`).join(',') + '}',
  ].join('\n');
  const usr = [
    `人物: ${name}`,
    `身份类型: ${f.type || '未知'}`,
    `年龄: ${f.age || '未知'}`,
    `所在地: ${f.location || '未知'}`,
    `当前阶段: ${f.stage || ''}(${STAGE_LABEL[f.stage] || ''})`,
    `已有内容(仅供参考, 请给出不同的新版本):\n${known}`,
  ].join('\n');
  return [
    { role: 'system', content: sys },
    { role: 'user', content: usr },
  ];
}

export function parseRerollJson(text) {
  let t = String(text || '').trim();
  t = t.replace(/```json/gi, '').replace(/```/g, '');
  t = sanitizeJsonString(t);
  const obj = JSON.parse(t); // 重抽结果结构简单, 解析失败就直接抛错让上层提示重试
  if (!obj || typeof obj !== 'object') throw new Error('重抽结果不是有效对象');
  return obj;
}

export async function rerollFigure(name, fieldsOverride) {
  const data = await getData();
  const f = data.figures[name];
  if (!f) { toastr.warning('找不到「' + name + '」的记录'); return; }
  const s = await getSettings();
  const template = fieldsOverride || getActiveTemplateForFigure(s, f);
  try {
    const msgs = buildRerollPrompt(name, f, template);
    const res = await chatComplete(msgs);
    const parsed = parseRerollJson(res);
    const data2 = await getData();
    if (!data2.figures[name]) { toastr.warning('该人物记录已不存在'); return; }
    let changed = 0;
    const rerolled = {};
    for (const item of template) {
      if (parsed[item.key] && String(parsed[item.key]).trim()) {
        rerolled[item.key] = String(parsed[item.key]).trim();
        data2.figures[name][item.key] = rerolled[item.key];
        changed++;
      }
    }
    if (changed) keepManualValues(data2.figures[name], rerolled);
    await saveData(data2);
    await refreshInjection(data2);
    toastr.success(`「${name}」已重新生成 (${changed} 项)`);
    await renderFloatPanel();
  } catch (e) {
    toastr.error('重抽失败: ' + e.message);
    console.error('[历史模拟器] reroll', e);
  }
}

export function buildStatePrompt(windowFloors, data, s, personas = []) {
  const scene = windowFloors.map(m => {
    const here = parsePresent(m.message);
    return `[#${m.message_id} ${m.name}${here ? ` | 在场: ${here.join('、') || '无'}` : ''}] ${extractStoryText(m.message)}`;
  }).join('\n\n');

  // 成本优化: 不管有多少个人物记录在案, 只把这次剧情片段里实际提到名字/别名的人物
  // 塞进"已知名单"和"已有记录"里——没提到的人物完全不占这次请求的 token,
  // 玩得越久、记录的人物越多, 省下的比例越明显。
  const present = presentInFloors(windowFloors);
  const mustHave = present ? castOf(present, personas) : [];
  const allNames = present ? presentFigures(data, present) : Object.keys(data.figures);
  const relevantNames = present ? allNames : allNames.filter(name => {
    const al = data.aliases[name] || [];
    return [name, ...al].some(cand => cand && scene.includes(cand));
  });

  const known = relevantNames.map(name => {
    const al = data.aliases[name] || [];
    return al.length ? `${name}(别名: ${al.join('、')})` : name;
  });
  const memory = relevantNames.map(name => {
    const f = data.figures[name];
    return `【${name}】上次记录: 阶段=${f.stage || '未知'}; 方向=${f.considering || '(空)'}; 困扰=${f.struggle || '(空)'}; 计划=${f.next_plan || '(空)'}`;
  }).join('\n');

  const customFields = Array.isArray(s.customFields) ? s.customFields : [];

  const sys = [
    '你是一个"历史人物创作状态"记录员。阅读给定剧情片段，为其中出现的角色(以音乐家/画家/作家/诗人/剧作家/其他文艺创作者为主)，提取其"截至当前剧情时间点"的状态快照。',
    '此外, 如果片段中出现了明确、具体的当前故事时间(包括"三天后"这种能结合"已知当前故事时间"推出来的)，输出到 current_date，格式统一为 YYYY-MM-DD，只知道月份就写 YYYY-MM；取片段结尾时的时间。回忆、预告、信件落款里提到的其它日期不算当前时间；剧情中出现的小说、剧本、诗文、报刊文章、画作等作品内部写到的时间更不算。如果片段里没有明确给出，就留空，不要自己推测或编造。',
    '严格要求:',
    '- 片段里如果夹有作品正文(小说、剧本、诗文、文章、书信原文等)，作品内部的人物、事件和时间都不是剧情：不要为作品里的角色建记录，也不要把作品情节写成某人的经历。只记录"谁写了/读了/谈到这部作品"这类真正发生在剧情里的事。',
    ...(present && mustHave.length
      ? [`- 这几个人在场，每人都要给一条，一个也不能漏: ${mustHave.join('、')}。name 照这里的写法抄。不是创作者的(编辑、画商、管家等) type 填 Other，stage 留空，只填片段里看得出来的栏目。名单以外的人不记录。`]
      : ['- 只记录明确具有创作者身份、且在片段中有实际戏份的角色，普通角色、纯路人不记录。']),
    '- 只记录在场的人：和主角在同一场景里亲自出现的。只被提到、写信来、被转述或回忆、身在别处的人，不要建记录，也不要更新。片段开头标了"在场"名单的，以名单为准。',
    '- stage 只能是以下之一: Idea(构思中) / Sketching(草图或大纲) / Drafting(初稿中) / Revising(修改中) / Finalizing(定稿中) / Completed(已完成未发表) / Published(已发表首演展出)。没有足够信息判断时，保留角色已有的旧阶段，不要瞎猜跳跃。',
    ...[...BASE_FIELD_KEYS, ...TEMPLATE_FIELD_OPTIONS.map(f => f.key)].map(k => `- ${k} 字段: ${getFieldPrompt(k, s)}`),
    ...customFields.filter(cf => cf && cf.key && cf.prompt).map(cf => `- ${cf.key} 字段(用户自定义，标签"${cf.label || cf.key}"): ${cf.prompt}`),
    '- ended 字段: 如果剧情明确写出某项"上次记录"已经结束(困扰已解决、计划已完成或放弃、方向已搁置、癖好已改掉)且没有新内容替代，把对应字段名放进 ended 数组，只能用: struggle / next_plan / considering / habits。只是这次没提到，不算结束，不要放进去。',
    '- 所有字段: 宁可留空，不要用你自己对该历史人物生平的知识库去补全或纠正，只依据本次给定的剧情文本。',
    '- 复用"已知人物名单"中的主名；若识别出别名/代称，归并到已有主名，并在 aliases 里补充别名。',
    ...personaPromptLines(personas),
    '语言跟随剧情片段的主要语言。',
    '严格只输出 JSON，格式:',
    '{"current_date":"",' + (personas.length ? '"know_changes":[{"who":"","persona":"","level":"suspect/know","evidence":"原文"}],' : '') + '"figures":[{"name":"主名","aliases":["别名"],"type":"Composer/Painter/Writer/Poet/Playwright/Other","age":"","appearance":"","location":"","occupation_status":"","job":"","rank":"","stage":"Idea","considering":"","struggle":"","aesthetic_stance":"","habits":"","recent_completion":"","next_plan":"","public_status":"","social":"'
      + (customFields.filter(cf => cf && cf.key).map(cf => `","${cf.key}":"`).join(''))
      + '","ended":[],"change_note":"本次相较上次记录的变化，一句话，20字内"}]}',
  ].join('\n');

  const usr = [
    data.currentDate ? `已知当前故事时间: ${[data.currentDate, data.currentTime].filter(Boolean).join(' ')}` : '已知当前故事时间: (未知)',
    known.length ? `已知人物名单: ${known.join('; ')}` : '已知人物名单: (暂无)',
    personas.length ? knownForPrompt(data, personas) : '',
    memory ? `各人物已有记录:\n${memory}` : '各人物已有记录: (暂无)',
    `本次剧情片段:\n${scene}`,
    '请输出 JSON。',
  ].filter(Boolean).join('\n\n');

  return [
    { role: 'system', content: sys },
    { role: 'user', content: usr },
    { role: 'assistant', content: '{"current_date":"' },
  ];
}

export function mergeFigures(data, figures, windowFloors, s) {
  const topFloor = windowFloors.length ? windowFloors[windowFloors.length - 1].message_id : data.lastFloor;
  for (const f of figures) {
    if (!f || !f.name) continue;
    const name = String(f.name).trim();
    if (!name) continue;
    let mainName = name;
    for (const [m, al] of Object.entries(data.aliases)) {
      if ((al || []).includes(name) || m === name) { mainName = m; break; }
    }
    const incomingAliases = Array.isArray(f.aliases) ? f.aliases.map(String) : [];
    data.aliases[mainName] = Array.from(new Set([...(data.aliases[mainName] || []), ...incomingAliases]));

    const existed = data.figures[mainName];
    const prev = existed || { timeline: [] };
    const stage = STAGES.includes(f.stage) ? f.stage : (prev.stage || '');
    // "这次没提到"沿用旧内容; 剧情明确写了"已经结束"的才清空
    const ended = new Set((Array.isArray(f.ended) ? f.ended : []).filter(k => ['struggle', 'next_plan', 'considering', 'habits'].includes(k)));
    const pick = (k) => f[k] || (ended.has(k) ? '' : prev[k]) || '';
    // 从 prev 整份展开: 时间线、锁定、模板版本等不归剧情提取管的内容原样保留
    const next = Object.assign({}, prev, { stage, timeline: prev.timeline || [], updated_at_floor: topFloor });
    for (const k of ['type', 'age', 'appearance', 'location', 'occupation_status', 'job', 'rank', 'considering', 'struggle',
      'aesthetic_stance', 'habits', 'recent_completion', 'next_plan', 'public_status', 'social']) next[k] = pick(k);
    next.past = prev.past || [];
    next.not_yet = prev.not_yet || [];
    next.not_yet_locked = !!prev.not_yet_locked;
    // v3.0 留下的人物没有快照: 从这次更新开始记
    next.history = (Array.isArray(prev.history) ? prev.history.slice() : []);
    if (existed && prev.updated_at_floor !== topFloor) next.history.push({ floor: prev.updated_at_floor ?? -1, state: snapshotState(prev) });
    if (next.history.length > MAX_STATE_HISTORY) { next.history = next.history.slice(-MAX_STATE_HISTORY); next.history_truncated = true; }
    if (f.change_note) {
      next.timeline = [...next.timeline.filter(t => t.floor !== topFloor), { floor: topFloor, note: f.change_note }].slice(-s.maxTimelineLen);
    }
    // 自定义字段是动态的(用户自己加的), 没法写死在上面的对象字面量里, 这里单独循环合并
    for (const cf of (Array.isArray(s.customFields) ? s.customFields : [])) {
      if (!cf || !cf.key) continue;
      next[cf.key] = f[cf.key] || prev[cf.key] || '';
    }
    data.figures[mainName] = next;
  }
  data.lastFloor = Math.max(data.lastFloor ?? -1, topFloor);
  return data;
}

export function formatFigureForPrompt(name, f, currentDate) {
  // 跟"查看状态"卡片用同一套分桶逻辑。交给模型的只有"已经发生"的部分:
  // "尚未发生"清单和日期判断不了的条目只留在面板里给你看, 不交给模型。
  const { past: pastBucket, recent: recentYearItems, recentStart: recentYearStart, anchorText: anchor } = bucketTimeline(f, currentDate);
  const fmtDate = (it) => (it.type === 'habit' && it.until) ? `${it.date || '日期不详'} ~ ${it.until}` : (it.date || '日期不详');
  const { age: fixedAge, appearance: fixedAppearance } = splitAgeAppearance(f.age, f.appearance);
  const lines = [
    `[HISTORICAL_FIGURE_STATE]`,
    `Name: ${name}`,
    `Type: ${f.type || '未知'}`,
    `Age: ${fixedAge || '未知'}`,
    `Appearance: ${fixedAppearance || ''}`,
    `Location: ${f.location || '未知'}`,
    `Occupation_Status: ${f.occupation_status || ''}`,
    ``,
    `Stage: ${f.stage || 'Idea'} (${STAGE_LABEL[f.stage] || ''})`,
    `Considering: ${f.considering || '(暂无明确方向)'}`,
    `Current_Struggle: ${f.struggle || ''}`,
    `Recent_Completion: ${f.recent_completion || ''}`,
    `Next_Plan: ${f.next_plan || ''}`,
    ``,
    `Aesthetic_Stance: ${f.aesthetic_stance || ''}`,
    `Social: ${f.social || ''}`,
    `Public_Status: ${f.public_status || ''}`,
  ];
  lines.push('', '── ALREADY_HAPPENED (已经发生, 可安全使用, 含事件与已表现出的怪癖/习惯) ──');
  if (f.not_yet_reliable === false && pastBucket.length) lines.push('⚠️ AI 对该人物史料把握不足，以下仅供参考，不要当作确定的史实。');
  if (pastBucket.length) {
    for (const it of pastBucket) lines.push(`- [${fmtDate(it)}] ${it.change_type ? `[转折:${CHANGE_TYPE_LABEL[it.change_type] || it.change_type}] ` : ''}${it.content}`);
  } else {
    lines.push('(尚未生成，可用"生成历史时间线"功能补充)');
  }
  if (recentYearItems.length) {
    lines.push('', `── RECENT_YEAR (最近一年精写, ${recentYearStart} ~ ${anchor}, 可安全使用) ──`);
    for (const it of recentYearItems) lines.push(`- [${fmtDate(it)}] ${it.content}`);
  }
  const turningPoints = pastBucket.filter(it => it.change_type);
  if (turningPoints.length) {
    lines.push('', '── TURNING_POINTS (转变时间线, 可安全使用) ──');
    for (const it of turningPoints) lines.push(`- [${it.date || '日期不详'}] [${CHANGE_TYPE_LABEL[it.change_type] || it.change_type}] ${it.content}`);
  }
  if (f.timeline && f.timeline.length) {
    lines.push('', '── Recent_Changes (剧情中最近的变化记录) ──');
    for (const t of f.timeline) lines.push(`- #${t.floor}: ${t.note}`);
  }
  lines.push(
    '',
    `── TIMELINE_LOCK ──`,
    `1. 该人物只拥有截至当前剧情时间点已发生的经历、作品、人际关系与癖好(见上方 ALREADY_HAPPENED)。`,
    `2. 严禁使用该人物此后完成的作品、此后发生的历史事件、此后形成的思想转变或癖好来描写其当前言行；拿不准某件事此时是否已发生，就不要写。`,
    `3. Considering(构思方向) ≠ 已经动笔 ≠ 已经完成，不要把方向直接写成成品。`,
    `4. Next_Plan(计划) 不代表必然发生。`,
  );
  return lines.join('\n');
}

/**
 * 删楼/重刷时, 只把"剧情提取的现况"退回到该楼之前的那一版。
 * 历史时间线、锁定、模板版本、手动修改过的字段都不受影响。
 */
export function rollbackFigure(f, floor) {
  if (f.timeline && f.timeline.length) f.timeline = f.timeline.filter(t => t.floor < floor);
  if ((f.updated_at_floor ?? -1) < floor) return 'keep';
  const restore = (h, rest) => {
    for (const k of Object.keys(f)) if (!NON_STATE_KEYS.has(k)) delete f[k];
    Object.assign(f, JSON.parse(JSON.stringify(h.state)));
    f.timeline = (f.timeline || []).filter(t => t.floor < floor);
    f.updated_at_floor = h.floor;
    f.history = rest;
    return 'keep';
  };
  const hist = Array.isArray(f.history) ? f.history : null;
  for (let i = (hist ? hist.length : 0) - 1; i >= 0; i--) {
    if (hist[i].floor < floor) return restore(hist[i], hist.slice(0, i));
  }
  // 没有更早的快照: v3.0 留下的旧数据, 或回退得比保存的快照还早 → 保留现有内容, 等下次更新覆盖
  if (!hist || f.history_truncated) { f.updated_at_floor = floor - 1; return 'keep'; }
  // 这个人物就是在被撤掉的楼层里第一次出现的
  const hasOwn = f.not_yet_locked || f.manual || f.templatePresetId || (f.past || []).length || (f.not_yet || []).length;
  if (!hasOwn) return 'delete';
  if (!f.manual) for (const k of Object.keys(f)) if (!NON_STATE_KEYS.has(k) && k !== 'type') delete f[k];
  f.timeline = [];
  f.updated_at_floor = -1;
  return 'keep';
}

export async function rollbackFrom(floor) {
  const data = await getData();
  const before = JSON.stringify(data);
  for (const [name, f] of Object.entries(data.figures)) {
    if (rollbackFigure(f, floor) === 'delete') delete data.figures[name];
  }
  rollbackKnowledge(data, floor);
  for (const [n, at] of Object.entries(data.tried || {})) if (at >= floor) delete data.tried[n];
  if ((data.lastFloor ?? -1) >= floor) {
    const runs = Array.isArray(data.runs) ? data.runs : [];
    const undone = runs.filter(r => r.top >= floor);
    if (undone.length) {
      if (data.currentDate === undone[undone.length - 1].date) data.currentDate = undone[0].prevDate;
      data.lastFloor = Math.min(undone[0].prevLast, floor - 1);
      data.runs = runs.filter(r => r.top < floor);
    } else {
      data.lastFloor = floor - 1;
    }
  }
  if (JSON.stringify(data) !== before) {
    await saveData(data);
    await refreshInjection(data);
    await renderFloatPanel();
  }
}

/**
 * 显示时自动纠正: 如果 age 字段里混进了外貌描述(旧数据/AI 偶尔没遵守规则),
 * 而 appearance 字段还是空的, 就把 age 开头的"数字+岁"部分摘出来当年龄,
 * 剩下的部分挪进 appearance——不需要重新触发 AI 提取就能纠正显示。
 */
export function splitAgeAppearance(rawAge, rawAppearance) {
  let age = String(rawAge || '').trim();
  let appearance = String(rawAppearance || '').trim();
  if (age && !appearance) {
    const m = age.match(/^([0-9]{1,3}\s*(?:多|余)?\s*[岁歲](?:左右)?|[0-9]{1,3}(?:[-~至][0-9]{1,3})?)/);
    if (m && m[0].length < age.length) {
      const rest = age.slice(m[0].length).replace(/^[，,、\s]+/, '').trim();
      if (rest) {
        appearance = rest;
        age = m[0].trim();
      }
    }
  }
  return { age, appearance };
}
