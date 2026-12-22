// 与酒馆的所有接触都集中在这里, 不依赖酒馆助手。
import * as core from '/script.js';
import * as extensions from '/scripts/extensions.js';
import { extractStoryText } from './time.js';

/** 酒馆当前上下文。每次都重新取: 切换聊天后旧对象会失效。 */
export const ctx = () => globalThis.SillyTavern.getContext();

/** 旧版酒馆没把它放进上下文, 从模块里取 */
export const saveMetadata = () => (ctx().saveMetadataDebounced || extensions.saveMetadataDebounced)();

export const EV = () => ctx().eventTypes || ctx().event_types || {};
/** 酒馆会等每个监听函数做完才继续(显示消息、打开聊天), 所以这里只登记, 事情放到后台做, 不让酒馆等。 */
export function eventOn(name, fn) {
  if (!name) return;
  ctx().eventSource.on(name, (...args) => {
    setTimeout(async () => {
      try { await fn(...args); } catch (e) { console.error('[历史模拟器]', name, e); }
    }, 0);
  });
}

export function getChatKey() {
  const c = ctx();
  return String((c.getCurrentChatId && c.getCurrentChatId()) || c.chatId || '');
}
export function getLastFloorId() {
  const chat = ctx().chat;
  return Array.isArray(chat) ? chat.length - 1 : -1;
}
/** 当前聊天里可见的 AI 楼层。隐藏楼和柏宝书标为"番外"的楼不算剧情。 */
export async function getAiFloors() {
  const chat = ctx().chat || [];
  const out = [];
  for (let i = 0; i < chat.length; i++) {
    const m = chat[i];
    if (!m || m.is_user || m.is_system || (m.extra && (m.extra.bbs_omit || m.extra.type === 'narrator'))) continue;
    out.push({ message_id: i, name: m.name, role: 'assistant', message: String(m.mes || ''), extra: m.extra });
  }
  return out;
}
export async function getNewFloors(data) {
  return (await getAiFloors()).filter(m => m.message_id > (data.lastFloor ?? -1));
}

/** 用酒馆当前连接的模型发一次独立请求, 不带角色卡和聊天记录。 */
export async function callTavern(messages) {
  const generateRaw = ctx().generateRaw || core.generateRaw;
  if (typeof generateRaw !== 'function') throw new Error('这个版本的酒馆不支持独立请求, 请在设置里改用自己的接口');
  // 结尾的"预填"有些模型不接受, 去掉后由解析部分兜底
  const list = messages[messages.length - 1]?.role === 'assistant' ? messages.slice(0, -1) : messages;
  const system = list.filter(m => m.role === 'system').map(m => m.content).join('\n\n');
  const user = list.filter(m => m.role !== 'system').map(m => m.content).join('\n\n');
  if (generateRaw.length === 0) { // 新版酒馆: 对象参数
    return generateRaw({ prompt: user, systemPrompt: system, responseLength: 8192, trimNames: false });
  }
  return generateRaw(user, null, false, false, system, 8192); // 旧版酒馆: 位置参数
}

/** 最近几层(含你刚发的)里出现的文字, 用来判断这次该带上哪些人物 */
export function recentText(chat, depth) {
  return (chat || []).filter(m => m && !m.is_system).slice(-depth)
    .map(m => (m.is_user ? String(m.mes || '') : extractStoryText(m.mes))).join('\n');
}
