// 谁和你在同一个场景: 读楼层自带的状态栏 [Status|时刻|日期|…|天气|地点|在场的人|…]。
// 只被提到、写信来、在别处的人都不算在场。
import { ctx } from './tavern.js';

const PRESENT_AT = 6; // 状态栏第 7 栏是在场的人
const norm = (x) => String(x || '').toLowerCase().replace(/[\s.．·・‧\-—_"'“”‘’]/g, '').replace(/先生$/, '');
const parts = (x) => String(x || '').split(/[\s·・‧.．]+/).map(norm).filter(Boolean);
const has = (list, n) => n.length >= 2 && list.includes(n); // 单个字不算, 免得"让"认成让·朱利安

/** 这一楼在场的人; 没有状态栏时返回 null (不等于没有人) */
export function parsePresent(message) {
  const text = String(message || '').replace(/<(think|thinking|cot|analysis)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
  const bars = [...text.matchAll(/\[\s*Status\s*[|｜]([^\]\n]*)\]/gi)];
  if (!bars.length) return null;
  const cell = `|${bars[bars.length - 1][1]}`.split(/[|｜]/)[PRESENT_AT];
  if (cell === undefined) return null;
  return cell.split(/[、，,;；/／]/)
    .filter(x => !/[（(][^）)]*(离开|离场|不在|未到)[^）)]*[）)]/.test(x))
    .map(x => x.replace(/[（(][^）)]*[）)]/g, '').trim())
    .filter(x => x && !/^(无|没有|暂无|-+)$/.test(x));
}

/** "提奥"和"提奥·梵高"是同一个人; "提奥·梵高"和"文森特·梵高"不是 */
export function sameName(a, b) {
  if (!norm(a) || !norm(b)) return false;
  if (norm(a) === norm(b)) return true;
  const pa = parts(a), pb = parts(b);
  if (pa.length > 1 && pb.length > 1) return false;
  return pa.length > 1 ? has(pa, norm(b)) : pb.length > 1 && has(pb, norm(a));
}

/** 人物记录里, 哪些人在这份在场名单上 */
export function presentFigures(data, present) {
  const all = Object.keys(data.figures || {}).map(n => ({ n, keys: [n, ...((data.aliases || {})[n] || [])] }));
  const hit = new Set();
  for (const p of present) {
    const exact = all.filter(x => x.keys.some(k => norm(k) && norm(k) === norm(p)));
    for (const x of (exact.length ? exact : all.filter(y => y.keys.some(k => sameName(k, p))))) hit.add(x.n);
  }
  return Object.keys(data.figures || {}).filter(n => hit.has(n));
}

const isStory = (m) => m && !m.is_user && !m.is_system && !(m.extra && (m.extra.bbs_omit || m.extra.type === 'narrator'));

/**
 * 当前场景。known=false 表示最新一楼没有状态栏, 认不出。asked 是你在那之后发的话。
 * 生成时酒馆给的 sent 可能已被正则去掉状态栏, 所以只用它判断是不是在重刷, 内容一律看聊天原文。
 */
export function currentScene(sent) {
  let chat = (ctx().chat || []).slice();
  if (Array.isArray(sent) && sent.length && sent[sent.length - 1].is_user) {
    const lastUser = chat.map(m => !!(m && m.is_user)).lastIndexOf(true);
    if (lastUser >= 0) chat = chat.slice(0, lastUser + 1); // 重刷: 正要被换掉的那一楼不算
  }
  let i = chat.length - 1;
  while (i >= 0 && !isStory(chat[i])) i--;
  const names = i >= 0 ? parsePresent(chat[i].mes) : null;
  const asked = chat.slice(i + 1).filter(m => m && m.is_user && !m.is_system).map(m => String(m.mes || '')).join('\n');
  return { known: !!names, names: names || [], floor: i, asked };
}

/** 这几楼合起来谁在场; 有一楼认不出就返回 null */
export function presentInFloors(floors) {
  const lists = floors.map(m => parsePresent(m.message));
  return lists.length && lists.every(Boolean) ? [...new Set(lists.flat())] : null;
}
/** 在场名单里去掉你自己和你的马甲, 剩下的才是要记的人 */
export function castOf(names, personas = []) {
  const me = [String(ctx().name1 || ''), ...personas.flatMap(p => [p.owner, p.name, ...(p.aliases || [])])].filter(Boolean);
  return names.filter(n => !/^[我你]$/.test(n) && !me.some(x => sameName(n, x)));
}
/** 在场、但还没有任何记录的人 */
export function missingFigures(data, names, personas) {
  return castOf(names, personas).filter(n => !presentFigures(data, [n]).length);
}

/** AI 交回来的人物里, 去掉这几楼都不在场的。名字写法对不上名单的, 换成已有记录或名单上的写法 */
export function keepPresent(figures, floors, data = {}) {
  const present = presentInFloors(floors);
  if (!present) return figures;
  // "外文名（中文名）"这种写法, 括号里外都试一遍
  const forms = (x) => [...new Set([String(x || ''), ...String(x || '').split(/[（()）]/)].map(y => y.trim()).filter(Boolean))];
  const out = [];
  for (const f of figures) {
    if (!f || !f.name) continue;
    const al = Array.isArray(f.aliases) ? f.aliases : [];
    if (present.some(p => sameName(f.name, p))) { out.push(f); continue; }
    const p = present.find(x => [f.name, ...al].flatMap(forms).some(n => sameName(n, x)));
    if (!p) continue;
    const name = presentFigures(data, [p])[0] || p;
    out.push(Object.assign({}, f, { name, aliases: [...new Set([...al, ...forms(f.name)])].filter(n => !/[（()）]/.test(n) && n !== name) }));
  }
  return out;
}
