// 马甲(笔名、化名): 每个马甲背后是谁, 以及每个人物对它知道多少。
// "马甲是谁"按角色卡保存, 换聊天(周目)后仍在; "谁知道了"存在各自的聊天里, 新周目从零开始。
import { getSettings, saveData, saveSettings } from './storage.js';
import { ctx } from './tavern.js';
import { compareToAnchor, extractStoryText, normalizeDateText, parseDateRange } from './time.js';

export const LEVELS = ['suspect', 'know'];
export const LEVEL_LABEL = { suspect: '起疑', know: '知道' };
export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const norm = (x) => String(x || '').toLowerCase().replace(/[\s.．·・‧\-—_"'“”‘’《》「」]/g, '');

export function cardKey() {
  const c = ctx();
  if (c.groupId) return `group:${c.groupId}`;
  return (c.characters && c.characters[c.characterId] && c.characters[c.characterId].avatar) || '';
}
export async function getPersonas() {
  const all = (await getSettings()).personas || {};
  return Array.isArray(all[cardKey()]) ? all[cardKey()] : [];
}
export async function savePersonas(list) {
  const key = cardKey();
  if (!key) throw new Error('请先打开一个聊天');
  await saveSettings({ personas: Object.assign({}, (await getSettings()).personas || {}, { [key]: list }) });
}

/* ---------- 认名字 ---------- */
export const personaNames = (p) => [p.name, ...(p.aliases || []), p.code].filter(x => String(x || '').trim().length >= 2);
export function findPersona(personas, name) {
  const n = norm(name);
  return n ? personas.find(p => p.id === name || personaNames(p).some(x => norm(x) === n)) : undefined;
}
export const ownerOf = (p) => String(p.owner || ctx().name1 || '').trim();
export const isPersonaFigure = (personas, name) => !!findPersona(personas, name);

/** AI 提取出来的人物里, 马甲不是另外的真人: 去掉单独的记录, 也不许混进任何人的别名 */
export function dropPersonaFigures(figures, personas) {
  if (!personas.length) return figures;
  return figures.filter(f => f && f.name && !findPersona(personas, f.name))
    .map(f => Object.assign({}, f, { aliases: (Array.isArray(f.aliases) ? f.aliases : []).filter(a => !findPersona(personas, a)) }));
}
/** 旧记录里已经混进去的马甲 */
export function personaLeftovers(data, personas) {
  const figures = Object.keys(data.figures).filter(n => findPersona(personas, n));
  const aliases = Object.entries(data.aliases).filter(([n, al]) => !figures.includes(n) && (al || []).some(a => findPersona(personas, a))).map(([n]) => n);
  return { figures, aliases };
}
export function cleanLeftovers(data, personas) {
  const { figures } = personaLeftovers(data, personas);
  for (const n of figures) { delete data.figures[n]; delete data.aliases[n]; }
  for (const n of Object.keys(data.aliases)) data.aliases[n] = (data.aliases[n] || []).filter(a => !findPersona(personas, a));
}

/* ---------- 谁知道什么 ---------- */
export function knowledgeOf(data, pid) {
  const out = [];
  for (const [who, m] of Object.entries(data.know || {})) if (m && m[pid]) out.push(Object.assign({ who }, m[pid]));
  return out;
}
/** 写了日期、而剧情还没走到那天的, 先不生效 */
export function isEffective(e, currentDate) {
  const d = parseDateRange(e.date), a = parseDateRange(currentDate);
  return !(d && a && compareToAnchor(d, a) === 'future');
}
export function setKnowledge(data, who, pid, entry) {
  data.know = data.know || {};
  const cur = data.know[who] && data.know[who][pid];
  if (!entry) {
    if (cur) delete data.know[who][pid];
    if (data.know[who] && !Object.keys(data.know[who]).length) delete data.know[who];
    return;
  }
  const { prev: _drop, ...before } = cur || {};
  (data.know[who] = data.know[who] || {})[pid] = Object.assign({}, entry, cur ? { prev: before } : {});
}
/** 重刷/删楼: 那几层里得知的事没有发生过, 退回之前的状态 */
export function rollbackKnowledge(data, floor) {
  data.knowPending = (data.knowPending || []).filter(p => p.floor < floor);
  for (const who of Object.keys(data.know || {})) {
    for (const pid of Object.keys(data.know[who])) {
      const e = data.know[who][pid];
      if (!(Number.isInteger(e.floor) && e.floor >= floor)) continue;
      if (e.prev && !(Number.isInteger(e.prev.floor) && e.prev.floor >= floor)) data.know[who][pid] = e.prev;
      else delete data.know[who][pid];
    }
    if (!Object.keys(data.know[who]).length) delete data.know[who];
  }
}

/* ---------- AI 提出, 你来确认 ---------- */
export function personaPromptLines(personas) {
  if (!personas.length) return [];
  const list = personas.map(p => `${[p.name, ...(p.aliases || [])].join(' / ')} = ${ownerOf(p)}的马甲`).join('；');
  return [
    `- 马甲名单: ${list}。这些名字都不是另外的真人：不要为它们建人物记录，也不要写进任何人的 aliases。`,
    '- know_changes 字段: 只在片段里明确写出某个人物因为具体线索开始怀疑、或确实得知某个马甲背后是谁时才填。level 用 suspect(有具体线索而起疑，如地址相同、笔迹相同、旁人说漏、易容露馅) 或 know(本人承认、亲眼撞破、证据确凿)。who 是得知的那个人，不能是马甲的主人。evidence 必须逐字抄一句片段原文。',
    '- 下面这些都不算 know_changes: 只是谈到、读到或称赞这个名字；只觉得文风相像；只有旁白或读者知道；人物已知名单里早就写明的。知道一个马甲不等于知道其他的。没有就给空数组。',
  ];
}
export function knownForPrompt(data, personas) {
  const rows = personas.map(p => {
    const k = knowledgeOf(data, p.id);
    return k.length ? `${p.name}: ${k.map(e => `${e.who}(${LEVEL_LABEL[e.level]})`).join('、')}` : '';
  }).filter(Boolean);
  return rows.length ? `已经登记的知情人: ${rows.join('；')}` : '';
}
/** 程序先核一遍, 站得住的才放进"待确认"。返回新增条数。 */
export function collectProposals(data, changes, personas, floors) {
  if (!personas.length || !Array.isArray(changes)) return 0;
  data.knowPending = data.knowPending || [];
  data.knowRejected = data.knowRejected || [];
  let added = 0;
  for (const c of changes) {
    if (!c || !LEVELS.includes(c.level)) continue;
    const p = findPersona(personas, c.persona);
    let who = String(c.who || '').trim();
    if (!p || !who || findPersona(personas, who)) continue;
    for (const [m, al] of Object.entries(data.aliases || {})) if (m === who || (al || []).includes(who)) { who = m; break; }
    // 名单里可能写成"某某（某报秘书）"来区分同姓的人
    who = Object.keys(data.know || {}).find(k => { const b = k.replace(/[（(].*[）)]$/, ''); return b === who || b.endsWith('·' + who); }) || who;
    if (norm(who) === norm(ownerOf(p)) || norm(who) === norm(ctx().name1)) continue;
    const cur = data.know && data.know[who] && data.know[who][p.id];
    if (cur && LEVELS.indexOf(cur.level) >= LEVELS.indexOf(c.level)) continue;
    const ev = String(c.evidence || '').trim().slice(0, 120), nev = norm(ev);
    const hit = nev.length >= 4 ? floors.find(f => norm(extractStoryText(f.message)).includes(nev)) : null;
    const same = (x) => x.who === who && x.pid === p.id && x.level === c.level;
    if (data.knowPending.some(same)) continue;
    if (data.knowRejected.some(x => same(x) && x.ev === nev)) continue;
    data.knowPending.push({ id: newId(), who, pid: p.id, level: c.level, evidence: ev, quoted: !!hit, date: data.currentDate || '', floor: hit ? hit.message_id : floors[floors.length - 1].message_id });
    added++;
  }
  return added;
}
export async function decideProposal(data, id, accept) {
  const x = (data.knowPending || []).find(p => p.id === id);
  if (!x) return;
  data.knowPending = data.knowPending.filter(p => p.id !== id);
  if (accept) setKnowledge(data, x.who, x.pid, { level: x.level, date: x.date, source: x.evidence, floor: x.floor });
  else data.knowRejected = [...(data.knowRejected || []), { who: x.who, pid: x.pid, level: x.level, ev: norm(x.evidence) }].slice(-50);
  await saveData(data);
}

/* ---------- 交给剧情 AI 的知情清单 ---------- */
export function formatPersonaBlock(personas, data) {
  if (!personas.length) return '';
  const owners = [...new Set(personas.map(ownerOf))].join('、');
  const lines = [
    '[IDENTITY_KNOWLEDGE]',
    '（只用来把握谁知道什么，不要在正文里复述或解释这份清单。）',
    `下面是${owners}使用的马甲。除了写明“知道”的人，其他人物只认识署名，把它当成另一个人：不能认出，不能暗示已经猜到，也不能把${owners}的事算到它头上。`,
    '“起疑”的人可以试探、打听，但不能当成事实说。知道其中一个，不等于知道其他的。',
  ];
  for (const p of personas) {
    const k = knowledgeOf(data, p.id).filter(e => isEffective(e, data.currentDate));
    const names = (lv) => k.filter(e => e.level === lv).map(e => e.who).join('、') || '无';
    lines.push(`- ${p.name}${(p.aliases || []).length ? `（${p.aliases.join('、')}）` : ''}＝${ownerOf(p)}｜知道：${names('know')}｜起疑：${names('suspect')}${p.look ? `｜露面时的样子：${p.look}` : ''}${p.address ? `｜收信地址：${p.address}` : ''}`);
  }
  return lines.join('\n');
}

/* ---------- 导入导出 ---------- */
const cleanPersona = (x) => ({
  id: newId(), name: String(x.name || '').trim(), code: String(x.code || '').trim(), owner: String(x.owner || '').trim(),
  aliases: (Array.isArray(x.aliases) ? x.aliases : []).map(a => String(a).trim()).filter(Boolean),
  look: String(x.look || '').trim(), field: String(x.field || '').trim(), address: String(x.address || '').trim(),
});
/** 同名的马甲更新内容、保留原来的知情记录; 文件里的知情人只补没有登记过的 */
export function importPersonas(json, personas, data) {
  if (!json || !Array.isArray(json.personas)) throw new Error('这不是马甲文件');
  const list = personas.slice();
  let added = 0, updated = 0, known = 0;
  for (const raw of json.personas) {
    const p = cleanPersona(raw);
    if (!p.name) continue;
    const i = list.findIndex(q => norm(q.name) === norm(p.name));
    if (i >= 0) { list[i] = Object.assign({}, list[i], p, { id: list[i].id }); updated++; } else { list.push(p); added++; }
  }
  for (const k of (Array.isArray(json.know) ? json.know : [])) {
    const p = findPersona(list, k.persona), who = String(k.who || '').trim();
    if (p && k.was) setKnowledge(data, String(k.was), p.id, null); // 同一个人换了更准确的写法
    if (!p || !who || !LEVELS.includes(k.level) || (data.know && data.know[who] && data.know[who][p.id])) continue;
    setKnowledge(data, who, p.id, { level: k.level, date: normalizeDateText(k.date), source: String(k.source || '') });
    known++;
  }
  return { list, added, updated, known };
}
export function exportPersonas(personas, data) {
  return {
    app: 'histsim', type: 'personas', version: 1,
    personas: personas.map(({ id, ...p }) => p),
    know: personas.flatMap(p => knowledgeOf(data, p.id).map(e => ({ who: e.who, persona: p.name, level: e.level, date: e.date || '', source: e.source || '' }))),
  };
}
