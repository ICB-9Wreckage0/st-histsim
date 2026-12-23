// 资料文件夹: 直接读你电脑上的文件夹, 不往酒馆里复制任何东西。
// 浏览器记住的是"这个文件夹的读取许可", 存在浏览器自己的 IndexedDB 里。
import { APP } from './constants.js';
import { cardKey } from './personas.js';
import { showSidePanel } from './panel.js';
import { getData, getSettings, saveData, saveSettings } from './storage.js';
import { escapeHtml } from './util.js';

const ghost = 'background:rgba(var(--hsim-accent-rgb),0.15); color:var(--hsim-panel-text); box-shadow:none;';
const attr = (s) => escapeHtml(s).replace(/"/g, '&quot;');
const canPick = () => typeof window.showDirectoryPicker === 'function';
const picked = new Map(); // 不支持长期许可的浏览器: 这次打开期间选过的文件 { name, files:[{dir,name,file}] }

export function idb(mode, fn) {
  return new Promise((ok, fail) => {
    const open = indexedDB.open(`${APP}_library`, 1);
    open.onupgradeneeded = () => open.result.createObjectStore('folders');
    open.onerror = () => fail(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('folders', mode), req = fn(tx.objectStore('folders'));
      tx.oncomplete = () => { open.result.close(); ok(req.result); };
      tx.onerror = tx.onabort = () => { open.result.close(); fail(tx.error); };
    };
  });
}
const key = () => cardKey() || 'default';

const KINDS = ['letters', 'articles'];
const own = (kind) => `${key()}|${kind}`; // 某一页自己的文件夹; key() 是两页共用的上一层

async function stored(k, ask) {
  if (picked.has(k)) return { root: picked.get(k) };
  if (!canPick()) return { root: null };
  const handle = await idb('readonly', s => s.get(k)).catch(() => null);
  if (!handle) return { root: null };
  let p = await handle.queryPermission({ mode: 'read' });
  if (p !== 'granted' && ask) p = await handle.requestPermission({ mode: 'read' }).catch(() => 'prompt');
  return p === 'granted' ? { root: handle } : { root: null, waiting: handle.name };
}
/** 共用的那个文件夹是不是也管这一页: 比如它其实是专放书信的, 文章页就不能拿来用 */
function fits(kind, root, dirs) {
  const other = KINDS.find(k => k !== kind);
  return !!guessDir(kind, dirs) || GUESS[kind].test(root.name) || !GUESS[other].test(root.name);
}
/** 拿到这一页要读的文件夹。ask: 由你的点击触发时, 可以弹浏览器的许可框 */
async function getRoot(kind, ask) {
  const mine = await stored(own(kind), ask);
  if (mine.root || mine.waiting) return mine;
  const shared = await stored(key(), ask);
  if (!shared.root) return shared.waiting && !fits(kind, { name: shared.waiting }, []) ? { root: null } : shared;
  return fits(kind, shared.root, await subfolders(shared.root)) ? shared : { root: null };
}
/** 选的是装着书信、文章的上一层, 就两页共用; 选的是专门的文件夹, 就只归这一页 */
async function keepRoot(kind, root) {
  const dirs = await subfolders(root), shared = !!guessDir(kind, dirs);
  const put = async (k, v) => {
    if (v && v.files) { picked.set(k, v); return; }
    picked.delete(k);
    if (canPick()) await idb('readwrite', s => (v ? s.put(v, k) : s.delete(k)));
  };
  await put(shared ? key() : own(kind), root);
  const changed = shared ? KINDS.filter(k => k === kind || guessDir(k, dirs)) : [kind];
  if (shared) for (const k of changed) await put(own(k), null);
  for (const k of changed) await rememberDir(k, undefined); // 换了文件夹, 以前选的子文件夹作废
}
async function pickFolder(kind) {
  await keepFor(kind, await window.showDirectoryPicker({ id: APP, mode: 'read' }));
}
/** 马甲页选文件夹: 选的是上一层就和书信、文章共用, 否则只用来找马甲文件 */
async function keepForPersonas(root) {
  const dirs = await subfolders(root), kind = KINDS.find(k => guessDir(k, dirs));
  if (kind) { await keepRoot(kind, root); return; }
  if (root.files) picked.set(own('personas'), root);
  else { picked.delete(own('personas')); await idb('readwrite', s => s.put(root, own('personas'))); }
}
async function keepFor(kind, root) { return kind === 'personas' ? keepForPersonas(root) : keepRoot(kind, root); }
async function takeFiles(kind, files) {
  const list = [...files].map(file => {
    const parts = (file.webkitRelativePath || file.name).split('/');
    return { name: parts.pop(), root: parts.shift() || '', dir: parts.join('/'), file };
  });
  if (list.length) await keepFor(kind, { name: list[0].root, files: list });
}

async function subfolders(root) {
  const out = [];
  if (root.files) out.push(...new Set(root.files.map(f => f.dir.split('/')[0]).filter(Boolean)));
  else for await (const [name, h] of root.entries()) if (h.kind === 'directory' && !name.startsWith('.')) out.push(name);
  return out.sort((a, b) => a.localeCompare(b, 'zh'));
}
/** 只读这一层的 txt 和 md, 里面的子文件夹(比如旧信)不混进来 */
async function filesIn(root, dir) {
  if (root.files) return root.files.filter(f => f.dir === dir && /\.(txt|md)$/i.test(f.name)).map(f => ({ name: f.name, file: async () => f.file }));
  const h = dir ? await root.getDirectoryHandle(dir) : root;
  const out = [];
  for await (const [name, f] of h.entries()) if (f.kind === 'file' && /\.(txt|md)$/i.test(name)) out.push({ name, file: () => f.getFile() });
  return out;
}
export async function readText(f) {
  const buf = await (await f.file()).arrayBuffer();
  let t;
  try { t = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { t = new TextDecoder('gb18030').decode(buf); }
  return t.replace(/\r\n/g, '\n').trim();
}

const GUESS = { letters: /信/, articles: /文章|作品|(?<!审)稿/ };
/** 优先名字里带"新"的, 避开"旧" */
function guessDir(kind, dirs) {
  const hit = dirs.filter(d => GUESS[kind].test(d));
  return hit.find(d => /新/.test(d)) || hit.find(d => !/旧/.test(d)) || '';
}
async function chosenDir(kind, dirs) {
  const here = ((await getData()).folders || {})[kind];
  const last = (((await getSettings()).folders || {})[key()] || {})[kind];
  return [here, last].find(d => d === '' || dirs.includes(d)) ?? guessDir(kind, dirs);
}
async function rememberDir(kind, dir) {
  const all = (await getSettings()).folders || {};
  await saveSettings({ folders: Object.assign({}, all, { [key()]: Object.assign({}, all[key()], { [kind]: dir }) }) });
  const data = await getData();
  data.folders = Object.assign({}, data.folders, { [kind]: dir });
  await saveData(data);
}

/** 打开某一类资料。没有文件夹可读时返回 { files: null }, 页面上显示"选文件夹" */
export async function openFolder(kind, ask = true) {
  const { root, waiting } = await getRoot(kind, ask);
  if (!root) return { kind, files: null, waiting };
  try {
    const dirs = await subfolders(root), dir = await chosenDir(kind, dirs);
    return { kind, root: root.name, dirs, dir, files: await filesIn(root, dir) };
  } catch (e) {
    console.warn('[历史模拟器] 文件夹读不出来', e);
    return { kind, files: null, lost: root.name };
  }
}
/** 资料文件夹里(或它下一层)名叫 name 的文件 */
export async function findFile(name, ask = false) {
  for (const k of [own('personas'), key(), ...KINDS.map(own)]) {
    const { root } = await stored(k, ask);
    if (!root) continue;
    if (root.files) {
      const f = root.files.find(x => x.name === name && !x.dir.includes('/'));
      if (f) return { name, file: async () => f.file };
      continue;
    }
    for (const d of ['', ...await subfolders(root).catch(() => [])]) {
      try {
        const h = await (d ? await root.getDirectoryHandle(d) : root).getFileHandle(name);
        return { name, file: () => h.getFile() };
      } catch (e) { /* 这一层没有 */ }
    }
  }
  return null;
}

/** 资料文件夹里(或它下一层)名叫 dir 的文件夹, 列出其中的 json。没有这个文件夹返回 null */
export async function findDirFiles(dir, ask = false) {
  for (const k of [own('personas'), key(), ...KINDS.map(own)]) {
    const { root } = await stored(k, ask);
    if (!root) continue;
    if (root.files) {
      const list = root.files.filter(f => (f.dir === dir || (f.dir.endsWith('/' + dir) && f.dir.split('/').length === 2)) && /\.json$/i.test(f.name));
      if (list.length) return list.map(f => ({ name: f.name, time: f.file.lastModified, file: async () => f.file }));
      continue;
    }
    for (const d of root.name === dir ? [null] : ['', ...await subfolders(root).catch(() => [])]) {
      let h;
      try { h = d === null ? root : await (d ? await root.getDirectoryHandle(d) : root).getDirectoryHandle(dir); } catch (e) { continue; }
      const out = [];
      for await (const [name, f] of h.entries()) {
        if (f.kind === 'file' && /\.json$/i.test(name)) out.push({ name, time: (await f.getFile()).lastModified, file: () => f.getFile() });
      }
      return out;
    }
  }
  return null;
}
/** 存在浏览器里的一份副本, 原文件坏了时顶上 */
export const storedCopy = (name) => idb('readonly', s => s.get(own('copy:' + name))).catch(() => null);
export const keepCopy = (name, value) => idb('readwrite', s => s.put(value, own('copy:' + name))).catch(() => {});

/* ---------- 书信页、文章页共用的文件夹栏 ---------- */
const tag = 'display:inline-block; width:auto; margin:0; padding:3px 11px; border-radius:12px; font-size:0.8em; font-weight:400; line-height:1.5; cursor:pointer; ' + ghost;
const fileInput = '<input type="file" id="hsim_fd_files" webkitdirectory multiple style="display:none;">';
/** 平时只是左上角一个写着文件夹名的小标签, 点开才能换 */
export function folderBar(f) {
  const what = f.kind === 'letters' ? '书信' : '文章';
  if (f.waiting) {
    return `<div class="hsim-fd" style="margin:-8px 0 10px;"><button type="button" id="hsim_fd_allow" class="hsim-btn" style="${tag}">📁 ${escapeHtml(f.waiting)} · 点一下继续读取</button> <button type="button" id="hsim_fd_pick" class="hsim-btn" style="${tag}">换</button>${fileInput}</div>`;
  }
  if (!f.files) {
    const why = f.lost ? `「${escapeHtml(f.lost)}」读不出来，可能改了名或移走了。请重新选。` : `选你放${what}的文件夹，或者它的上一层。`;
    return `<div class="hsim-fd" style="margin:-8px 0 10px;"><button type="button" id="hsim_fd_pick" class="hsim-btn" style="${tag}">📁 选文件夹</button>
      <div style="font-size:0.8em; opacity:0.7; margin-top:6px;">${why}只在原处读，不复制，不发给 AI。${canPick() ? '' : '这个浏览器记不住文件夹，刷新后要重选；用 Chrome 或 Edge 打开 127.0.0.1 就不用。'}</div>${fileInput}</div>`;
  }
  return `<details class="hsim-fd" style="margin:-8px 0 10px;">
      <summary title="点开可以换文件夹" style="${tag} list-style:none; max-width:100%; box-sizing:border-box; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">📁 ${escapeHtml(f.dir || f.root)}</summary>
      <div style="display:flex; gap:6px; align-items:center; margin-top:8px; font-size:0.82em;">
        ${f.dirs.length ? `<select id="hsim_fd_dir" class="hsim-select" aria-label="读哪个子文件夹" style="flex:1; min-width:0; padding:4px 10px;">${['', ...f.dirs].map(d => `<option value="${attr(d)}" ${d === f.dir ? 'selected' : ''}>${escapeHtml(d || `${f.root}（这一层）`)}</option>`).join('')}</select>` : ''}
        <button type="button" id="hsim_fd_pick" class="hsim-btn" style="width:auto; flex:none; margin:0; padding:4px 12px; font-size:1em; ${ghost}">换文件夹</button>
      </div>${fileInput}
    </details>`;
}
export function bindFolderBar($info, kind, reopen) {
  $info.off('.hsimFolder'); // 三个页面共用这几个按钮, 只留当前这一页的
  const safe = (fn) => async (e) => { try { await fn(e); } catch (err) { if (err && err.name !== 'AbortError') toastr.error('打不开文件夹: ' + err.message); } };
  $info.on('click.hsimFolder', '#hsim_fd_allow', () => reopen());
  $info.on('click.hsimFolder', '#hsim_fd_pick', safe(async () => {
    if (!canPick()) { $info.find('#hsim_fd_files').trigger('click'); return; }
    await pickFolder(kind);
    reopen();
  }));
  $info.on('change.hsimFolder', '#hsim_fd_files', safe(async (e) => { await takeFiles(kind, e.target.files || []); reopen(); }));
  $info.on('change.hsimFolder', '#hsim_fd_dir', safe(async (e) => { await rememberDir(kind, String($(e.target).val())); reopen(); }));
}
/** 只读地看一篇全文 */
export function showText({ title, sub, text, act, ns, back }) {
  const $info = showSidePanel(`
    <div class="hsim-panel hsim-scroll" style="max-height:60vh;">
      <button type="button" class="hsim-btn hsim-ft-back" style="width:auto; margin:0 0 10px; padding:4px 12px; font-size:0.82em; ${ghost}">← 返回</button>
      <h3>${escapeHtml(title)}</h3>
      <div style="font-size:0.8em; opacity:0.75; margin-bottom:10px;">${escapeHtml(sub)}</div>
      <div class="hsim-fulltext" style="white-space:pre-wrap; line-height:1.7; font-size:0.92em;">${escapeHtml(text)}</div>
      <button type="button" class="hsim-btn hsim-ft-back" style="${ghost}">返回</button>
    </div>`, act);
  $info.off('.' + ns);
  $info.on(`click.${ns}`, '.hsim-ft-back', () => back());
}
