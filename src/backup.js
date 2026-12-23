// 备份与恢复: 一个文件装下设置、马甲名单、当前聊天的人物记录和知情情况。接口密钥不放进去。
import { APP, DEFAULT_SETTINGS } from './constants.js';
import { rollbackFrom } from './figures.js';
import { refreshInjection } from './inject.js';
import { loadLetters, mergeLetters } from './letters.js';
import { idb } from './library.js';
import { busy } from './main.js';
import { closeSidePanel, renderFloatPanel, showSidePanel, updatePersonaBadge } from './panel.js';
import { cardKey, getPersonas, importPersonas, savePersonas } from './personas.js';
import { emptyData, getData, getSettings, saveData, saveSettings } from './storage.js';
import { ctx, getChatKey, getLastFloorId } from './tavern.js';
import { applyTheme } from './theme.js';
import { followStoryTime } from './time.js';
import { escapeHtml } from './util.js';

const ghost = 'background:rgba(var(--hsim-accent-rgb),0.15); color:var(--hsim-panel-text); box-shadow:none;';
const card = 'padding:8px 10px; margin-bottom:8px; border-radius:12px; background:rgba(var(--hsim-accent-rgb),0.07);';
const UNDO = 'undo'; // 恢复之前自动留一份, 存在浏览器里
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const clone = (x) => JSON.parse(JSON.stringify(x));
const hash = (t) => { let h = 0; for (const c of String(t || '')) h = (h * 31 + c.codePointAt(0)) | 0; return h; };
const mesAt = (i) => (ctx().chat || [])[i];

/* ---------- 做备份 ---------- */
export async function makeBackup() {
  const { personas, folders, endpoints, ...settings } = await getSettings();
  settings.endpoints = Object.fromEntries(Object.entries(endpoints || {}).map(([k, e]) => [k, { url: e.url || '', model: e.model || '' }]));
  const c = ctx(), out = { app: APP, type: 'backup', version: 1, made: new Date().toISOString(), card: { key: cardKey(), name: String(c.name2 || '') }, settings, personas: personas || {} };
  if (cardKey() && (c.chat || []).length) {
    const data = await getData();
    out.chat = { id: getChatKey(), mark: data.lastFloor >= 0 && mesAt(data.lastFloor) ? hash(mesAt(data.lastFloor).mes) : null, data: clone(data), letters: await loadLetters().catch(() => []) };
  }
  return out;
}
const stamp = (iso) => { const d = new Date(iso), p = (n) => String(n).padStart(2, '0'); return Number.isNaN(+d) ? '时间不详' : `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
async function download() {
  const b = await makeBackup();
  const url = URL.createObjectURL(new Blob([JSON.stringify(b, null, 2)], { type: 'application/json' }));
  const name = `历史模拟器备份_${b.card.name || '设置'}_${stamp(b.made).replace(/[: ]/g, '-')}.json`.replace(/[\\/:*?"<>|]/g, '_');
  $('<a>').attr({ href: url, download: name })[0].click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  toastr.success('备份已下载');
}

/* ---------- 读备份 ---------- */
const HEX = /^#[0-9a-fA-F]{6}$/;
/** 只收认识的设置项, 颜色必须是颜色 */
function cleanSettings(raw, current) {
  const out = {};
  for (const [k, def] of Object.entries(DEFAULT_SETTINGS)) {
    const v = raw[k];
    if (v === undefined || k === 'endpoints') continue;
    if (Array.isArray(def) !== Array.isArray(v) || typeof def !== typeof v) continue;
    out[k] = v;
  }
  for (const k of ['accentColorLight', 'accentColorDark']) if (out[k] && !HEX.test(out[k])) delete out[k];
  if (out.accentPresets) out.accentPresets = out.accentPresets.filter(c => HEX.test(c));
  if (out.customFields) out.customFields = out.customFields.filter(f => isObj(f) && /^[\w-]+$/.test(f.key || '')).map(f => Object.assign({}, f, { color: HEX.test(f.color || '') ? f.color : '#a855f7' }));
  if (isObj(raw.endpoints)) { // 地址和模型照备份, 密钥用你现在填着的; 地址变了就不带密钥, 免得发错地方
    out.endpoints = clone(current.endpoints || {});
    for (const k of Object.keys(DEFAULT_SETTINGS.endpoints)) {
      const e = raw.endpoints[k], now = out.endpoints[k] || {};
      if (isObj(e)) out.endpoints[k] = { url: String(e.url || ''), model: String(e.model || ''), key: String(e.url || '') === String(now.url || '') ? now.key || '' : '' };
    }
  }
  return out;
}
const personaList = (x) => (Array.isArray(x) ? x : []).filter(p => isObj(p) && p.id && p.name);

/** 认出文件是哪一种: 完整备份 / 马甲文件 / 旧版导出的设置 */
export function readBackup(text) {
  let j;
  try { j = JSON.parse(String(text).replace(/^\uFEFF/, '')); } catch (e) { throw new Error('文件读不出来，不是有效的 JSON'); }
  if (isObj(j) && j.app === APP && j.type === 'backup') {
    if (j.version > 1) throw new Error('这份备份来自更新的插件版本，请先更新插件');
    if (j.chat && !(isObj(j.chat) && isObj(j.chat.data) && isObj(j.chat.data.figures))) throw new Error('备份里的人物记录不完整');
    return j;
  }
  if (isObj(j) && Array.isArray(j.personas)) return { type: 'personas', file: j };
  if (isObj(j) && (Array.isArray(j.templatePresets) || isObj(j.fieldPrompts))) return { type: 'backup', made: '', settings: j, personas: {} };
  throw new Error('这不是历史模拟器的备份文件');
}
/** 备份是不是同一段剧情: 同一个聊天, 或改过名、开过分支但那一楼内容一样 */
function sameStory(b) {
  if (!b.chat) return false;
  if (b.chat.id === getChatKey()) return true;
  const m = mesAt(b.chat.data.lastFloor);
  return b.chat.mark !== null && b.chat.mark !== undefined && !!m && hash(m.mes) === b.chat.mark;
}
/** 同名的马甲沿用现在的编号, 这样没恢复的那些聊天里的知情记录还对得上 */
function alignIds(list, now) {
  const ids = {};
  const out = list.map(p => { const q = now.find(x => x.name === p.name); ids[p.id] = q ? q.id : p.id; return Object.assign({}, p, { id: ids[p.id] }); });
  return { list: out, ids };
}

/** 恢复到另一段剧情: 楼层号对不上了, 全部去掉, 以后重刷才不会误退 */
function dropFloors(data) {
  for (const f of Object.values(data.figures)) {
    f.updated_at_floor = -1;
    f.history = []; f.history_truncated = true;
    f.timeline = (f.timeline || []).map(t => Object.assign({}, t, { floor: -1 }));
  }
  for (const m of Object.values(data.know)) for (const e of Object.values(m)) { delete e.floor; delete e.prev; }
  data.knowPending = []; data.runs = [];
  data.lastFloor = getLastFloorId();
}

/** pick: { settings, personas, chat } 勾了哪几样就恢复哪几样 */
export async function applyBackup(b, pick) {
  if (busy) throw new Error('正在更新人物，等它完成再恢复');
  if (pick.chat && !getChatKey()) throw new Error('请先打开要恢复的聊天');
  const undo = JSON.stringify(await makeBackup());
  try { await idb('readwrite', s => s.put(undo, UNDO)); } catch (e) { await download(); } // 浏览器存不了就下载成文件
  const now = await getPersonas(), theirs = personaList((b.personas || {})[(b.card || {}).key]);
  let ids = {};
  if (pick.personas) {
    const all = clone((await getSettings()).personas || {});
    for (const [k, l] of Object.entries(b.personas || {})) if (k !== b.card.key && k !== cardKey()) all[k] = alignIds(personaList(l), all[k] || []).list;
    await saveSettings({ personas: all });
    if (cardKey()) { const r = alignIds(theirs, now); ids = r.ids; await savePersonas(r.list); }
  } else for (const p of theirs) { const q = now.find(x => x.name === p.name); if (q) ids[p.id] = q.id; }
  if (pick.settings) await saveSettings(cleanSettings(b.settings, await getSettings()));
  if (pick.chat) {
    const same = sameStory(b), data = await getData(); // 用现在的 data 打底, 才会存进当前这个聊天
    for (const k of Object.keys(data)) delete data[k];
    Object.assign(data, emptyData(), clone(b.chat.data));
    for (const k of ['aliases', 'know', 'figures']) if (!isObj(data[k])) data[k] = {};
    for (const k of ['knowPending', 'knowRejected', 'runs']) if (!Array.isArray(data[k])) data[k] = [];
    for (const [who, m] of Object.entries(data.know)) data.know[who] = Object.fromEntries(Object.entries(m || {}).map(([id, e]) => [ids[id] || id, e]));
    for (const k of ['knowPending', 'knowRejected']) data[k] = data[k].map(x => Object.assign({}, x, { pid: ids[x.pid] || x.pid }));
    if (!same) dropFloors(data);
    await saveData(data);
    if (same) await rollbackFrom(getLastFloorId() + 1); // 备份之后删掉的楼层, 里面的内容不算数
    if (Array.isArray(b.chat.letters)) await mergeLetters(b.chat.letters);
  }
  applyTheme(await getSettings());
  const data = await getData();
  await followStoryTime({ forceSync: true });
  await refreshInjection(await getData());
  updatePersonaBadge(data);
  await renderFloatPanel();
}

/* ---------- 页面 ---------- */
const count = (x) => Object.keys(x || {}).length;
const safe = (fn) => async (e) => { try { await fn(e); } catch (err) { console.warn('[历史模拟器]', err); toastr.error(err.message); } };

export async function openBackupPanel() {
  const undo = await idb('readonly', s => s.get(UNDO)).catch(() => null);
  let last = null;
  try { last = undo && readBackup(undo); } catch (e) { /* 留底坏了就不显示 */ }
  const $info = showSidePanel(`
    <div class="hsim-panel hsim-scroll" style="max-height:60vh;">
      <h3>备份与恢复</h3>
      <div style="font-size:0.85em; opacity:0.8; margin-bottom:10px;">一个文件装下：设置和模板、马甲名单、当前这个聊天的人物记录和谁知道什么。别的聊天要打开它再备份一次。<br><br>接口密钥不会放进去。书信和文章本来就在你自己的文件夹里，也不在里面。</div>
      <button type="button" id="hsim_bk_save" class="hsim-btn" style="margin-top:0;">💾 下载备份</button>
      <button type="button" id="hsim_bk_open" class="hsim-btn" style="${ghost}">📂 从备份恢复</button>
      <input type="file" id="hsim_bk_file" accept=".json" style="display:none;">
      ${last ? `<div style="${card} margin-top:14px;"><div style="font-size:0.85em;">上次恢复之前自动留了一份（${stamp(last.made)}${last.card && last.card.name ? '，' + escapeHtml(last.card.name) : ''}）。</div>
        <button type="button" id="hsim_bk_undo" class="hsim-btn" style="width:auto; margin-top:6px; padding:4px 12px; font-size:0.82em; ${ghost}">退回到那时</button></div>` : ''}
      <button type="button" id="hsim_bk_close" class="hsim-btn" style="${ghost}">✕ 关闭</button>
    </div>`, 'settings');
  $info.off('.hsimBackup');
  $info.on('click.hsimBackup', '#hsim_bk_save', safe(download));
  $info.on('click.hsimBackup', '#hsim_bk_open', () => { $info.find('#hsim_bk_file').trigger('click'); });
  $info.on('change.hsimBackup', '#hsim_bk_file', safe(async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const text = await file.text();
    e.target.value = '';
    openRestorePage(readBackup(text));
  }));
  $info.on('click.hsimBackup', '#hsim_bk_undo', () => openRestorePage(last));
  $info.on('click.hsimBackup', '#hsim_bk_close', () => closeSidePanel());
}

async function openRestorePage(b) {
  if (b.type === 'personas') { // 单独的马甲文件: 和马甲页的导入一样, 只增不删
    const d = await getData(), r = importPersonas(b.file, await getPersonas(), d);
    await savePersonas(r.list);
    await saveData(d);
    await refreshInjection(d);
    toastr.success(`这是马甲文件：新增 ${r.added} 个，更新 ${r.updated} 个，补上 ${r.known} 条知情记录`);
    return;
  }
  const opened = !!cardKey() && (ctx().chat || []).length > 0, same = sameStory(b);
  const cardName = (b.card && b.card.name) || '', mine = personaList((b.personas || {})[(b.card || {}).key]).length, nPersona = Object.values(b.personas || {}).reduce((n, l) => n + personaList(l).length, 0);
  const row = (id, label, detail, on, can = true) => `<label style="display:flex; gap:10px; align-items:flex-start; ${card} cursor:pointer; ${can ? '' : 'opacity:0.5;'}">
      <input type="checkbox" id="${id}" class="hsim-check" style="flex:none; margin-top:3px;" ${on && can ? 'checked' : ''} ${can ? '' : 'disabled'}><span>${label}<span style="display:block; font-size:0.8em; opacity:0.75;">${detail}</span></span></label>`;
  const chatNote = !b.chat ? '备份里没有' : `${count(b.chat.data.figures)} 个人物，剧情时间 ${escapeHtml(b.chat.data.currentDate || '不详')}。`
    + (!opened ? '<br>先打开要恢复的聊天。' : same ? '会换掉这个聊天现在的记录。' : `<br><span style="color:#d97706;">这份记录来自另一个聊天「${escapeHtml(b.chat.id)}」，勾上会换掉当前聊天的记录。</span>`);
  const $info = showSidePanel(`
    <div class="hsim-panel hsim-scroll" data-keep-open style="max-height:60vh;">
      <h3>要恢复哪些？</h3>
      <div style="font-size:0.85em; opacity:0.8; margin-bottom:10px;">${b.made ? `备份时间：${stamp(b.made)}` : '旧版导出的设置'}${cardName ? ` · ${escapeHtml(cardName)}` : ''}</div>
      ${row('hsim_rs_settings', '设置和模板', '接口密钥保持你现在填的。', isObj(b.settings), isObj(b.settings))}
      ${row('hsim_rs_personas', '马甲名单', nPersona ? `${mine} 个。会换掉这张角色卡现在的名单。` : '备份里没有', true, nPersona > 0)}
      ${row('hsim_rs_chat', '人物记录和谁知道什么', chatNote, same, !!b.chat && opened)}
      <div style="font-size:0.8em; opacity:0.75; margin-bottom:10px;">恢复之前会自动留一份现在的，后悔了可以退回。</div>
      <div style="display:flex; gap:8px;">
        <button type="button" id="hsim_rs_go" class="hsim-btn" style="flex:1; margin-top:0;">恢复</button>
        <button type="button" id="hsim_rs_no" class="hsim-btn" style="flex:1; margin-top:0; ${ghost}">取消</button>
      </div>
    </div>`, 'settings');
  $info.off('.hsimBackup');
  const key = getChatKey();
  $info.on('click.hsimBackup', '#hsim_rs_no', () => openBackupPanel());
  $info.on('click.hsimBackup', '#hsim_rs_go', safe(async () => {
    const on = (id) => $info.find('#' + id).prop('checked');
    const pick = { settings: on('hsim_rs_settings'), personas: on('hsim_rs_personas'), chat: on('hsim_rs_chat') };
    if (!pick.settings && !pick.personas && !pick.chat) { toastr.warning('先勾选要恢复的内容'); return; }
    if (getChatKey() !== key) throw new Error('聊天已切换，请重新打开备份');
    await applyBackup(b, pick);
    toastr.success('已恢复');
    openBackupPanel();
  }));
}
