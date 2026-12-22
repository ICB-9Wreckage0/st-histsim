// 书信: 只存进酒馆的 user/files 文件夹, 从不进提示词, 也不发给任何模型。
import { APP } from './constants.js';
import { closeSidePanel, showSidePanel } from './panel.js';
import { getData } from './storage.js';
import { ctx, getChatKey, saveMetadata } from './tavern.js';
import { compareToAnchor, normalizeDateText, parseDateRange } from './time.js';
import { escapeHtml } from './util.js';

const STATUS = ['已寄出', '已送达', '草稿', '没寄出'];
const me = () => String(ctx().name1 || '').trim() || '我'; // 主角: 用酒馆里你自己的名字
const attr = (s) => escapeHtml(s).replace(/"/g, '&quot;');
let cache = null; // { id, letters }

/* ---------- 读写文件 ---------- */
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

/* ---------- 从 txt 导入 ---------- */
function decode(buf) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { return new TextDecoder('gb18030').decode(buf); }
}
/** 按文件名猜日期、双方和笔名, 猜不出的留空给你填 */
export function guessLetter(name, text) {
  const base = String(name).replace(/\.(txt|md)$/i, '').trim();
  const r = parseDateRange(base) || parseDateRange(String(text).slice(0, 120));
  let rest = base.replace(/^\s*\d{4}\s*[-年\/.]\s*\d{1,2}\s*[-月\/.]\s*\d{1,2}\s*[日号]?\s*/, '');
  const L = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), date: r ? normalizeDateText(r.min === r.max ? r.min : r.min.slice(0, 7)) : '', from: '', to: '', pen: '', arrive: '', status: '已寄出', note: '', text, src: base };
  const pen = rest.match(/^([A-Z])\1/); // 文件名里的笔名缩写, 如 EE、UU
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

export async function openLettersPanel(filter = '') {
  let letters;
  try { letters = await loadLetters(); } catch (e) { toastr.error(e.message); return; }
  const anchor = parseDateRange((await getData()).currentDate);
  const rows = letters.slice().sort(byDate).map(l => {
    const st = shownStatus(l, anchor);
    const color = { 预写: '#fbbf24', 草稿: '#9ca3af', 没寄出: '#9ca3af', 已送达: '#4ade80' }[st] || 'inherit';
    return `<div class="hsim-letter" data-id="${attr(l.id)}" data-find="${attr([l.date, l.from, l.to, l.pen, l.note, l.src].join(' ').toLowerCase())}" style="padding:8px 10px; margin-bottom:6px; border-radius:12px; cursor:pointer; background:rgba(var(--hsim-accent-rgb),0.07);">
      <div style="display:flex; gap:8px;"><b style="flex:1;">${escapeHtml(l.from || '？')} → ${escapeHtml(l.to || '？')}</b><span style="font-size:0.8em; color:${color};">${st}</span></div>
      <div style="font-size:0.8em; opacity:0.7;">${escapeHtml(l.date || '日期不详')}${l.pen ? ' · ' + escapeHtml(l.pen) : ''}${l.note ? ' · ' + escapeHtml(l.note) : ''}</div>
    </div>`;
  }).join('');
  const $info = showSidePanel(`
    <div class="hsim-panel hsim-scroll" style="max-height:60vh;">
      <h3>书信 · ${letters.length}</h3>
      <div style="font-size:0.8em; opacity:0.75; margin-bottom:10px;">信只存进酒馆的文件夹，不会发给 AI。</div>
      <div style="display:flex; gap:8px; margin-bottom:10px;">
        <button type="button" id="hsim_lt_add" class="hsim-btn" style="flex:1; margin-top:0;">＋ 新信</button>
        <button type="button" id="hsim_lt_import" class="hsim-btn" style="flex:1; margin-top:0; ${ghost}">导入 txt</button>
        <input type="file" id="hsim_lt_file" multiple accept=".txt,.md" style="display:none;">
      </div>
      ${letters.length > 5 ? `<input type="text" id="hsim_lt_find" class="hsim-input" style="width:100%; margin-bottom:10px;" placeholder="搜人名、笔名、日期" value="${attr(filter)}">` : ''}
      <div id="hsim_lt_list">${rows || '<div style="opacity:0.6; padding:8px 0;">还没有信。可以一次选中多个 txt 导入。</div>'}</div>
      <button type="button" id="hsim_lt_close" class="hsim-btn" style="${ghost}">✕ 关闭</button>
    </div>`, 'letters');
  $info.off('.hsimLetters');
  const applyFilter = () => {
    const q = String($info.find('#hsim_lt_find').val() || '').trim().toLowerCase();
    $info.find('.hsim-letter').each(function () { $(this).toggle(!q || String($(this).attr('data-find')).includes(q)); });
  };
  applyFilter();
  $info.on('input.hsimLetters', '#hsim_lt_find', applyFilter);
  $info.on('click.hsimLetters', '#hsim_lt_close', () => closeSidePanel());
  $info.on('click.hsimLetters', '#hsim_lt_add', async () => openLetterEditor({ id: '', date: (await getData()).currentDate || '', from: me(), to: '', pen: '', arrive: '', status: '草稿', note: '', text: '' }));
  $info.on('click.hsimLetters', '.hsim-letter', (e) => {
    const l = letters.find(x => x.id === $(e.currentTarget).attr('data-id'));
    if (l) openLetterEditor(l);
  });
  $info.on('click.hsimLetters', '#hsim_lt_import', () => $info.find('#hsim_lt_file').trigger('click'));
  $info.on('change.hsimLetters', '#hsim_lt_file', async (e) => {
    const files = [...(e.target.files || [])];
    if (!files.length) return;
    try {
      const list = await loadLetters();
      let added = 0, same = 0;
      for (const file of files) {
        const text = decode(await file.arrayBuffer()).replace(/\r\n/g, '\n').trim();
        if (list.some(l => l.text === text)) { same++; continue; }
        list.push(guessLetter(file.name, text)); added++;
      }
      if (added) await saveLetters(list);
      toastr.success(`导入 ${added} 封${same ? `，${same} 封已经有了，跳过` : ''}。寄信人和日期是按文件名猜的，请核对一下`);
    } catch (err) { toastr.error('导入失败: ' + err.message); }
    openLettersPanel();
  });
}

function openLetterEditor(l) {
  const field = (id, label, val, ph = '') => `<div style="margin-bottom:8px;"><label for="${id}" style="display:block; font-size:0.82em; opacity:0.75; margin-bottom:3px;">${label}</label><input type="text" id="${id}" class="hsim-input" style="width:100%;" value="${attr(val || '')}" placeholder="${attr(ph)}"></div>`;
  const $info = showSidePanel(`
    <div class="hsim-panel hsim-scroll" data-keep-open style="max-height:60vh;">
      <h3>${l.id ? '编辑书信' : '新信'}</h3>
      ${field('hsim_le_date', '写信日期', l.date, '1889-08-27')}
      ${field('hsim_le_from', '寄信人', l.from)}
      ${field('hsim_le_to', '收信人', l.to)}
      ${field('hsim_le_pen', '涉及的笔名', l.pen, '没有就留空')}
      ${field('hsim_le_arrive', '送达日期', l.arrive, '不知道就留空')}
      <div style="margin-bottom:8px;"><label for="hsim_le_status" style="display:block; font-size:0.82em; opacity:0.75; margin-bottom:3px;">状态</label><select id="hsim_le_status" class="hsim-select" style="width:100%;">${STATUS.map(x => `<option ${x === l.status ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
      ${field('hsim_le_note', '要点', l.note, '收信人因此知道了什么')}
      <label for="hsim_le_text" style="display:block; font-size:0.82em; opacity:0.75; margin-bottom:3px;">全文</label>
      <textarea id="hsim_le_text" class="hsim-input" rows="10" style="width:100%; resize:vertical; border-radius:12px !important;">${escapeHtml(l.text || '')}</textarea>
      <div style="display:flex; gap:8px; margin-top:12px;">
        <button type="button" id="hsim_le_save" class="hsim-btn" style="flex:1; margin-top:0;">💾 保存</button>
        ${l.id ? '<button type="button" id="hsim_le_del" class="hsim-btn" style="flex:1; margin-top:0; background:linear-gradient(135deg,#ef4444,#b91c1c);">删除</button>' : ''}
        <button type="button" id="hsim_le_back" class="hsim-btn" style="flex:1; margin-top:0; ${ghost}">返回</button>
      </div>
    </div>`, 'letters');
  $info.off('.hsimLetters');
  const v = (id) => String($info.find('#' + id).val() || '').trim();
  $info.on('click.hsimLetters', '#hsim_le_back', () => openLettersPanel());
  $info.on('click.hsimLetters', '#hsim_le_save', async () => {
    const dateRaw = v('hsim_le_date'), arrRaw = v('hsim_le_arrive');
    const date = normalizeDateText(dateRaw), arrive = normalizeDateText(arrRaw);
    if ((dateRaw && !date) || (arrRaw && !arrive)) { toastr.warning('认不出这个日期, 请写成 1889-08-27'); return; }
    const next = Object.assign({}, l, { id: l.id || Date.now().toString(36) + Math.random().toString(36).slice(2, 7), date, arrive, from: v('hsim_le_from'), to: v('hsim_le_to'), pen: v('hsim_le_pen'), status: v('hsim_le_status'), note: v('hsim_le_note'), text: String($info.find('#hsim_le_text').val() || '') });
    try {
      const list = await loadLetters();
      const i = list.findIndex(x => x.id === next.id);
      if (i >= 0) list[i] = next; else list.push(next);
      await saveLetters(list);
      toastr.success('书信已保存');
      openLettersPanel();
    } catch (e) { toastr.error(e.message); }
  });
  let armed = false;
  $info.on('click.hsimLetters', '#hsim_le_del', async (e) => {
    if (!armed) { armed = true; $(e.currentTarget).text('再点一次删除'); return; }
    try {
      await saveLetters((await loadLetters()).filter(x => x.id !== l.id));
      toastr.success('已删除');
      openLettersPanel();
    } catch (err) { toastr.error(err.message); }
  });
}
