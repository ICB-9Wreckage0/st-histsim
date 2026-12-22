// 把"这次用得上的人物"临时放进提示词。不写世界书, 所以不会串到别的聊天, 也不会留下旧内容。
import { APP } from './constants.js';
import { formatFigureForPrompt } from './figures.js';
import { formatPersonaBlock, getPersonas, isPersonaFigure } from './personas.js';
import { getData, getSettings } from './storage.js';
import { ctx, recentText } from './tavern.js';

const IN_CHAT = 1, DEPTH = 4, ROLE_SYSTEM = 0;

async function scanDepth() {
  try { return Math.max(2, Number((await import('/scripts/world-info.js')).world_info_depth) || 2); } catch (e) { return 4; }
}
/** 按最近几层提到的人名挑人物, 提得越多越优先 */
export function buildInjection(data, text, max, personas = []) {
  const hits = [];
  for (const [name, f] of Object.entries(data.figures || {})) {
    if (isPersonaFigure(personas, name)) continue; // 马甲不是另外的真人
    let n = 0;
    for (const k of new Set([name, ...(data.aliases[name] || [])])) if (k) n += text.split(k).length - 1;
    if (n) hits.push({ name, f, n });
  }
  hits.sort((a, b) => b.n - a.n);
  return hits.slice(0, Math.max(1, max)).map(h => ({ name: h.name, content: formatFigureForPrompt(h.name, h.f, data.currentDate) }));
}
export async function refreshInjection(dataArg, chatArg) {
  const c = ctx();
  const s = await getSettings();
  const data = (dataArg && dataArg.figures) ? dataArg : await getData();
  const personas = (c.chat || []).length ? await getPersonas() : [];
  const list = s.enabled ? buildInjection(data, recentText(chatArg || c.chat, await scanDepth()), s.maxInject, personas) : [];
  const blocks = [s.enabled ? formatPersonaBlock(personas, data) : '', ...list.map(x => x.content)].filter(Boolean);
  c.setExtensionPrompt(APP, blocks.join('\n\n'), IN_CHAT, DEPTH, false, ROLE_SYSTEM);
  return list.map(x => x.name);
}
