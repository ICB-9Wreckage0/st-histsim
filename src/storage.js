// 设置存在酒馆的扩展设置里, 人物记录存在各自的聊天里, 所以不同聊天(周目)天然分开。
import { APP, DEFAULT_SETTINGS, NS } from './constants.js';
import { ctx, getChatKey, saveMetadata } from './tavern.js';

const OWNER = Symbol('chat'); // 这份记录属于哪个聊天

const clone = (x) => JSON.parse(JSON.stringify(x));

export async function getSettings() {
  const ext = ctx().extensionSettings;
  if (!ext[APP]) {
    // 第一次使用: 把旧脚本的设置(模板、接口、配色)抄过来, 旧的不动
    const old = ext.variables && ext.variables.global && ext.variables.global[NS];
    ext[APP] = old ? clone(old) : {};
    ctx().saveSettingsDebounced();
  }
  const s = Object.assign({}, clone(DEFAULT_SETTINGS), clone(ext[APP]));
  if (s.interval === 5 && !s.intervalSet) s.interval = DEFAULT_SETTINGS.interval; // 4.5.0 以前默认 5 楼, 看起来像没在更新
  return s;
}
export async function saveSettings(patch) {
  const ext = ctx().extensionSettings;
  ext[APP] = Object.assign({}, ext[APP] || {}, clone(patch));
  ctx().saveSettingsDebounced();
}

export function emptyData() {
  return {
    figures: {}, aliases: {}, lastFloor: -1,
    currentDate: '', // 当前故事时间
    currentTime: '', dateFloor: -1, dateSource: '', dateSkipped: '', // 时刻/来自哪一楼/来源/被判为作品内日期而忽略的文字
    know: {}, knowPending: [], knowRejected: [], // 谁识破了哪个马甲 / 等你确认的 / 你否掉的
    tried: {}, // 在场名单上已经读过的人 {名字: 楼层}, 免得没有记录的人每楼都触发更新
    runs: [], // 最近几次自动更新的记录 {top, prevLast, prevDate, date}, 重刷时据此退回进度和日期
  };
}
/** 返回的是副本, 改完要 saveData 才算数 */
export async function getData() {
  const meta = ctx().chatMetadata || {};
  // 这个聊天还没有插件记录时, 读旧脚本留下的记录(旧的不动, 下次保存时存成新的)
  const raw = meta[APP] || (meta.variables && meta.variables[NS]) || {};
  const data = Object.assign(emptyData(), clone(raw));
  data[OWNER] = getChatKey();
  return data;
}
export async function saveData(data) {
  const c = ctx();
  if (!c.chatMetadata || !(c.chat || []).length) return; // 没有打开聊天
  if (data[OWNER] !== undefined && data[OWNER] !== getChatKey()) { // 中途换了聊天: 绝不能写进别的周目
    console.warn('[历史模拟器] 聊天已切换, 这次的记录没有保存');
    return;
  }
  c.chatMetadata[APP] = clone(data);
  saveMetadata();
}
