// 书信: 直接读你电脑上放信的文件夹, 不复制进酒馆, 从不进提示词, 也不发给任何模型。
// 日期、双方、笔名按文件名认; 你在插件里改过的几项(不含正文)记在当前聊天里。
import { APP } from './constants.js';
import { bindFolderBar, folderBar, openFolder, readText } from './library.js';
import { closeSidePanel, showSidePanel } from './panel.js';
import { findPersona, getPersonas, ownerOf } from './personas.js';
import { getData, saveData } from './storage.js';
import { ctx, getChatKey, saveMetadata } from './tavern.js';
import { compareToAnchor, normalizeDateText, parseDateRange } from './time.js';
import { escapeHtml } from './util.js';

const STATUS = ['已寄出', '已送达', '草稿', '没寄出'];
const me = () => String(ctx().name1 || '').trim() || '我'; // 主角: 用酒馆里你自己的名字
const attr = (s) => escapeHtml(s).replace(/"/g, '&quot;');
let cache = null; // { id, letters }

/* ---------- 4.0 版导入进酒馆的旧副本 ---------- */
const fileName = (id) => `${APP}_letters_${id}.json`;
/** 每个聊天一份书信文件。复制聊天后会另开一份, 两边互不影响。 */
function letterRef(create) {
  const meta = ctx().chatMetadata, key = getChatKey();
  const ref = meta && meta[`${APP}_letters`];
  if (ref && ref.chat === key) return { id: ref.id, from: ref.id };
  if (!create) return { id: null, from: ref ? ref.id : null };
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  meta[`${APP}_letters`] = { id, chat: key };
  saveMetadata();
  return { id, from: ref ? ref.id : null };
}
async function readFile(id) {
  const res = await fetch(`/user/files/${fileName(id)}?t=${Date.now()}`, { cache: 'no-store' });
  if (res.status === 404) return [];
  if (!res.ok) throw new Error('读取书信文件失败 (' + res.status + ')');
  const j = await res.json(); // 文件损坏时在这里报错, 不会被当成空文件覆盖
  if (!Array.isArray(j.letters)) throw new Error('书信文件格式不对');
  return j.letters;
}
export async function loadLetters() {
  const { from } = letterRef(false);
  if (!from) { cache = { key: getChatKey(), letters: [] }; return []; }
  const letters = await readFile(from);
  cache = { key: getChatKey(), letters };
  return JSON.parse(JSON.stringify(letters));
}
async function saveLetters(letters) {
  if (!cache || cache.key !== getChatKey()) throw new Error('聊天已切换, 请重新打开书信页');
  const { id } = letterRef(true);
  const text = JSON.stringify({ app: APP, version: 1, chat: getChatKey(), updated: new Date().toISOString(), letters }, null, 2);
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const res = await fetch('/api/files/upload', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ name: fileName(id), data: btoa(bin) }) });
  if (!res.ok) throw new Error('保存书信失败: ' + (await res.text()).slice(0, 120));
  cache = { key: getChatKey(), letters: JSON.parse(JSON.stringify(letters)) };
}

/** 恢复备份时用: 只补上现在没有的 */
export async function mergeLetters(list) {
  const now = await loadLetters();
  const add = list.filter(l => l && l.id && l.text && !now.some(x => x.text === l.text));
  if (add.length) await saveLetters([...now, ...add]);
}

/* ---------- 认文件名 ---------- */
/** 按文件名猜日期、双方和笔名, 猜不出的留空给你填 */
export function guessLetter(name, text) {
  const base = String(name).replace(/\.(txt|md)$/i, '').trim();
  const r = parseDateRange(base) || parseDateRange(String(text).slice(0, 120));
  let rest = base.replace(/^\s*\d{4}\s*[-年\/.]\s*\d{1,2}\s*[-月\/.]\s*\d{1,2}\s*[日号]?\s*/, '');
  const L = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), date: r ? normalizeDateText(r.min === r.max ? r.min : r.min.slice(0, 7)) : '', from: '', to: '', pen: '', arrive: '', status: '已寄出', note: '', text, src: base };
  const pen = rest.match(/^([A-Z])\1/); // 文件名里的笔名缩写, 如 XX
  if (pen) { L.pen = pen[0]; rest = rest.slice(2); }
  if (/没写完|未完|草稿/.test(rest)) L.status = '草稿';
  rest = rest.replace(/[-—\s]*(没写完|未完|草稿|改|修改稿).*$/, '');
  const pair = rest.match(/^(.+?)[致→](.+?)(?:[（(].*)?$/);
  if (pair) { L.from = pair[1].trim(); L.to = pair[2].trim(); }
  else {
    const other = rest.replace(/[（(].*$/, '').trim();
    const reply = rest.match(/[（(](.+?)回复/); // 如: 某报（某某回复）
    if (reply) { L.from = reply[1]; L.to = other; } else if (other) { L.from = other; L.to = me(); }
  }
  return L;
}

/* ---------- 界面 ---------- */
const byDate = (a, b) => ((parseDateRange(a.date) || { min: '9999' }).min).localeCompare((parseDateRange(b.date) || { min: '9999' }).min);
/** 剧情还没走到的信标成"预写" */
function shownStatus(l, anchor) {
  if (l.status === '草稿' || l.status === '没寄出') return l.status;
  const d = parseDateRange(l.date);
  if (anchor && d && compareToAnchor(d, anchor) === 'future') return '预写';
  const a = parseDateRange(l.arrive);
  if (l.status === '已寄出' && anchor && a && compareToAnchor(a, anchor) === 'past') return '已送达';
  return l.status || '已寄出';
}
const ghost = 'background:rgba(var(--hsim-accent-rgb),0.15); color:var(--hsim-panel-text); box-shadow:none;';

const EDITABLE = ['date', 'from', 'to', 'pen', 'arrive', 'status', 'note'];

/** 文件夹里的信 + 你改过的几项 */
async function readFolderLetters(files) {
  const personas = await getPersonas(), info = (await getData()).letterInfo || {};
  const owners = [...new Set(personas.map(ownerOf))], hero = owners.length === 1 ? owners[0] : ''; // 酒馆里的名字和马甲页写的主人不同时, 用后者
  return Promise.all(files.map(async f => {
    const l = guessLetter(f.name, await readText(f));
    const p = l.pen && findPersona(personas, l.pen);
    if (p) l.pen = p.name;
    if (hero && l.to === me()) l.to = hero;
    return Object.assign(l, { id: f.name, guess: Object.assign({}, l) }, info[f.name] || {});
  }));
}

export async function openLettersPanel(filter = '') {
  const folder = await openFolder('letters');
  let letters = [], old = [];
  try {
    if (folder.files) letters = await readFolderLetters(folder.files);
    old = await loadLetters();
  } catch (e) { toastr.error(e.message); }
  const texts = new Set(letters.map(l => l.text));
  const copies = old.filter(l => texts.has(String(l.text).trim())); // 文件夹里有原件的
  const only = old.filter(l => !copies.includes(l)).map(l => Object.assign({}, l, { stored: true }));
  const all = [...letters, ...only];
  const anchor = parseDateRange((await getData()).currentDate);
  const rows = all.slice().sort(byDate).map(l => {
    const st = shownStatus(l, anchor);
    const color = { 预写: '#fbbf24', 草稿: '#9ca3af', 没寄出: '#9ca3af', 已送达: '#4ade80' }[st] || 'inherit';
    return `<div class="hsim-letter" data-id="${attr(l.id)}" data-find="${attr([l.date, l.from, l.to, l.pen, l.note, l.src].join(' ').toLowerCase())}" style="padding:8px 10px; margin-bottom:6px; border-radius:12px; cursor:pointer; background:rgba(var(--hsim-accent-rgb),0.07);">
      <div style="display:flex; gap:8px;"><b style="flex:1;">${escapeHtml(l.from || '？')} → ${escapeHtml(l.to || '？')}</b>${l.pen ? `<span class="hsim-pen" style="flex:none; align-self:center; font-size:0.75em; padding:1px 9px; border-radius:10px; background:rgba(var(--hsim-accent-rgb),0.3);">${escapeHtml(l.pen)}</span>` : ''}<span style="font-size:0.8em; color:${color};">${st}</span></div>
      <div style="font-size:0.8em; opacity:0.7;">${escapeHtml(l.date || '日期不详')}${l.note ? ' · ' + escapeHtml(l.note) : ''}${l.stored ? ' · 只存在酒馆里' : ''}</div>
    </div>`;
  }).join('');
  const $info = showSidePanel(`
    <div class="hsim-panel hsim-scroll" style="max-height:60vh;">
      <h3>书信${folder.files ? ' · ' + all.length : ''}</h3>
      ${folderBar(folder)}
      ${copies.length ? `<div style="font-size:0.85em; padding:8px 10px; margin-bottom:10px; border-radius:12px; background:rgba(var(--hsim-accent-rgb),0.07);">酒馆里还有 ${copies.length} 封以前导入的副本，文件夹里都有原件。<br><button type="button" id="hsim_lt_clean" class="hsim-btn" style="width:auto; margin-top:6px; padding:4px 12px; font-size:0.95em; ${ghost}">删掉酒馆里的副本</button></div>` : ''}
      ${all.length > 5 ? `<input type="text" id="hsim_lt_find" class="hsim-input" style="width:100%; margin-bottom:10px;" placeholder="搜人名、笔名、日期" value="${attr(filter)}">` : ''}
      <div id="hsim_lt_list">${rows || (folder.files ? '<div style="opacity:0.6; padding:8px 0;">这个文件夹里没有 txt 或 md。</div>' : '')}</div>
      <button type="button" id="hsim_lt_close" class="hsim-btn" style="${ghost}">✕ 关闭</button>
    </div>`, 'letters');
  $info.off('.hsimLetters');
  bindFolderBar($info, 'letters', () => openLettersPanel());
  const applyFilter = () => {
    const q = String($info.find('#hsim_lt_find').val() || '').trim().toLowerCase();
    $info.find('.hsim-letter').each(function () { $(this).toggle(!q || String($(this).attr('data-find')).includes(q)); });
  };
  applyFilter();
  $info.on('input.hsimLetters', '#hsim_lt_find', applyFilter);
  $info.on('click.hsimLetters', '#hsim_lt_close', () => closeSidePanel());
  $info.on('click.hsimLetters', '.hsim-letter', (e) => {
    const l = all.find(x => x.id === $(e.currentTarget).attr('data-id'));
    if (l) openLetterPage(l, String($info.find('#hsim_lt_find').val() || ''));
  });
  $info.on('click.hsimLetters', '#hsim_lt_clean', async () => {
    try {
      // 你在旧副本上改过的送达日期、要点等先挪过来, 再删副本
      const d = await getData();
      d.letterInfo = d.letterInfo || {};
      for (const c of copies) {
        const l = letters.find(x => x.text === String(c.text).trim());
        if (l && !d.letterInfo[l.id]) keepChanges(d, l, Object.assign({}, c, { pen: c.pen && l.guess.pen.startsWith(c.pen[0]) && c.pen.length === 2 ? l.guess.pen : c.pen }));
      }
      await saveData(d);
      await saveLetters(old.filter(l => !copies.includes(l)));
      toastr.success('副本已删掉，文件夹里的原件没有动');
    } catch (err) { toastr.error(err.message); }
    openLettersPanel();
  });
}

/** 只记和自动识别不一样的几项 */
function keepChanges(data, l, values) {
  const diff = {};
  for (const k of EDITABLE) if ((values[k] || '') !== (l.guess[k] || '')) diff[k] = values[k] || '';
  data.letterInfo = data.letterInfo || {};
  if (Object.keys(diff).length) data.letterInfo[l.id] = diff; else delete data.letterInfo[l.id];
}

function openLetterPage(l, filter) {
  const field = (id, label, val, ph = '') => `<div style="margin-bottom:8px;"><label for="${id}" style="display:block; font-size:0.82em; opacity:0.75; margin-bottom:3px;">${label}</label><input type="text" id="${id}" class="hsim-input" style="width:100%;" value="${attr(val || '')}" placeholder="${attr(ph)}"></div>`;
  const $info = showSidePanel(`
    <div class="hsim-panel hsim-scroll" data-keep-open style="max-height:60vh;">
      <button type="button" class="hsim-btn hsim-le-back" style="width:auto; margin:0 0 10px; padding:4px 12px; font-size:0.82em; ${ghost}">← 返回</button>
      <h3>${escapeHtml(l.from || '？')} → ${escapeHtml(l.to || '？')}</h3>
      <div style="font-size:0.8em; opacity:0.75; margin-bottom:10px;">${escapeHtml(l.src || '')}${l.pen ? ' · ' + escapeHtml(l.pen) : ''}</div>
      <div class="hsim-fulltext" style="white-space:pre-wrap; line-height:1.7; font-size:0.92em;">${escapeHtml(l.text || '')}</div>
      ${l.stored ? `<div style="font-size:0.82em; opacity:0.75; margin-top:14px;">这封只存在酒馆里，文件夹里没有。存成 txt 放进去，就会直接从那里读。</div>
      <div style="display:flex; gap:8px; margin-top:8px;">
        <button type="button" id="hsim_le_txt" class="hsim-btn" style="flex:1; margin-top:0;">存成 txt</button>
        <button type="button" id="hsim_le_del" class="hsim-btn" style="flex:1; margin-top:0; background:linear-gradient(135deg,#ef4444,#b91c1c);">从酒馆删除</button>
      </div>` : `<details style="margin-top:14px;"><summary style="cursor:pointer; font-size:0.9em;">日期、双方认错了？在这里改</summary>
        <div style="font-size:0.8em; opacity:0.75; margin:8px 0;">这里改的只记在当前聊天。正文请直接改文件夹里的那个文件。</div>
        ${field('hsim_le_date', '写信日期', l.date, '1889-08-27')}
        ${field('hsim_le_from', '寄信人', l.from)}
        ${field('hsim_le_to', '收信人', l.to)}
        ${field('hsim_le_pen', '涉及的笔名', l.pen, '没有就留空')}
        ${field('hsim_le_arrive', '送达日期', l.arrive, '不知道就留空')}
        <div style="margin-bottom:8px;"><label for="hsim_le_status" style="display:block; font-size:0.82em; opacity:0.75; margin-bottom:3px;">状态</label><select id="hsim_le_status" class="hsim-select" style="width:100%;">${STATUS.map(x => `<option ${x === l.status ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
        ${field('hsim_le_note', '要点', l.note, '收信人因此知道了什么')}
        <button type="button" id="hsim_le_save" class="hsim-btn">💾 保存</button>
      </details>`}
    </div>`, 'letters');
  $info.off('.hsimLetters');
  const v = (id) => String($info.find('#' + id).val() || '').trim();
  $info.on('click.hsimLetters', '.hsim-le-back', () => openLettersPanel(filter));
  $info.on('click.hsimLetters', '#hsim_le_save', async () => {
    const dateRaw = v('hsim_le_date'), arrRaw = v('hsim_le_arrive');
    const date = normalizeDateText(dateRaw), arrive = normalizeDateText(arrRaw);
    if ((dateRaw && !date) || (arrRaw && !arrive)) { toastr.warning('认不出这个日期, 请写成 1889-08-27'); return; }
    const d = await getData();
    keepChanges(d, l, { date, arrive, from: v('hsim_le_from'), to: v('hsim_le_to'), pen: v('hsim_le_pen'), status: v('hsim_le_status'), note: v('hsim_le_note') });
    await saveData(d);
    toastr.success('已保存');
    openLettersPanel(filter);
  });
  $info.on('click.hsimLetters', '#hsim_le_txt', () => {
    const url = URL.createObjectURL(new Blob([l.text || ''], { type: 'text/plain' }));
    const name = l.src || `${l.date || ''}${l.from || ''}致${l.to || ''}`;
    $('<a>').attr({ href: url, download: name.replace(/[\\/:*?"<>|]/g, '_') + '.txt' })[0].click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  });
  let armed = false;
  $info.on('click.hsimLetters', '#hsim_le_del', async (e) => {
    if (!armed) { armed = true; $(e.currentTarget).text('再点一次删除'); return; }
    try {
      await saveLetters((await loadLetters()).filter(x => x.id !== l.id));
      toastr.success('已删除');
      openLettersPanel(filter);
    } catch (err) { toastr.error(err.message); }
  });
}
