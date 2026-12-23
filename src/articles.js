// 文章: 直接读你电脑上放文章的文件夹, 只在这里列出来和看全文, 不发给任何模型。
import { bindFolderBar, folderBar, openFolder, readText, showText } from './library.js';
import { closeSidePanel, showSidePanel } from './panel.js';
import { findPersona, getPersonas } from './personas.js';
import { normalizeDateText } from './time.js';
import { escapeHtml } from './util.js';

const attr = (s) => escapeHtml(s).replace(/"/g, '&quot;');
const VENUE = /报|评论|信使|羽毛|杂志|画刊|月刊|周刊|年鉴|小册子|出版/;

/** 文件名: 日期可以在最前面, 也可以和刊物一起在最后("-刊物日期"); 两个相同大写字母是笔名缩写。0 开头的当作笔记。 */
export function guessArticle(name) {
  let rest = String(name).replace(/\.(txt|md)$/i, '').trim();
  const isNote = /^0/.test(rest);
  rest = rest.replace(/^[0@]+/, '').trim();
  const a = { id: name, isNote, title: '', pen: '', venue: '', date: '' };
  const head = rest.match(/^((?:1[6-9]|20)\d{2}\s*[-年\/.]\s*\d{1,2}\s*[-月\/.]\s*\d{1,2})\s*[日号]?\s*(?=\D)/);
  if (head && normalizeDateText(head[1] + (/[年月]/.test(head[1]) ? '日' : ''))) { a.date = normalizeDateText(head[1] + (/[年月]/.test(head[1]) ? '日' : '')); rest = rest.slice(head[0].length).trim(); }
  const pen = rest.match(/^([A-Z])\1/);
  if (pen) { a.pen = pen[0]; rest = rest.slice(2).trim(); }
  const d = !a.date && rest.match(/[-\s]*((?:1[6-9]|20)\d{2}-\d{1,2}(?:-\d{1,2})?)\s*$/);
  if (d) { a.date = normalizeDateText(d[1]); rest = rest.slice(0, d.index).trim(); }
  const i = rest.lastIndexOf('-');
  if (i > 0 && VENUE.test(rest.slice(i + 1))) { a.venue = rest.slice(i + 1).trim(); rest = rest.slice(0, i).trim(); }
  a.title = rest || name;
  return a;
}

export async function openArticlesPanel(filter = '') {
  const folder = await openFolder('articles');
  const personas = await getPersonas();
  const list = (folder.files || []).map(f => {
    const a = guessArticle(f.name), p = a.pen && findPersona(personas, a.pen);
    return Object.assign(a, { f, pen: p ? p.name : a.pen });
  }).sort((a, b) => (a.isNote - b.isNote) || a.pen.localeCompare(b.pen) || a.title.localeCompare(b.title, 'zh', { numeric: true }));
  const sub = (a) => [a.isNote ? a.pen : '', a.venue, a.date].filter(Boolean).join(' · ');
  let group = null;
  const rows = list.map(a => {
    const g = a.isNote ? '笔记、设定' : a.pen || '没写笔名';
    const head = g !== group ? `<div class="hsim-art-group" style="font-size:0.82em; opacity:0.75; margin:12px 0 6px;">${escapeHtml(g)}</div>` : '';
    group = g;
    return `${head}<div class="hsim-article" data-id="${attr(a.id)}" data-find="${attr([a.title, a.pen, a.venue, a.date, a.id].join(' ').toLowerCase())}" style="padding:8px 10px; margin-bottom:6px; border-radius:12px; cursor:pointer; background:rgba(var(--hsim-accent-rgb),0.07);">
      <b>${escapeHtml(a.title)}</b>${sub(a) ? `<div style="font-size:0.8em; opacity:0.7;">${escapeHtml(sub(a))}</div>` : ''}</div>`;
  }).join('');
  const $info = showSidePanel(`
    <div class="hsim-panel hsim-scroll" style="max-height:60vh;">
      <h3>文章${folder.files ? ' · ' + list.filter(a => !a.isNote).length : ''}</h3>
      ${folderBar(folder)}
      ${list.length > 5 ? `<input type="text" id="hsim_ar_find" class="hsim-input" style="width:100%;" placeholder="搜标题、笔名、刊物" value="${attr(filter)}">` : ''}
      <div>${rows || (folder.files ? '<div style="opacity:0.6; padding:8px 0;">这个文件夹里没有 txt 或 md。</div>' : '')}</div>
      <button type="button" id="hsim_ar_close" class="hsim-btn" style="background:rgba(var(--hsim-accent-rgb),0.15); color:var(--hsim-panel-text); box-shadow:none;">✕ 关闭</button>
    </div>`, 'articles');
  $info.off('.hsimArticles');
  bindFolderBar($info, 'articles', () => openArticlesPanel());
  const applyFilter = () => {
    const q = String($info.find('#hsim_ar_find').val() || '').trim().toLowerCase();
    $info.find('.hsim-article').each(function () { $(this).toggle(!q || String($(this).attr('data-find')).includes(q)); });
    $info.find('.hsim-art-group').each(function () { // 组里一篇都没搜到, 组名也收起
      $(this).toggle($(this).nextUntil('.hsim-art-group').filter((i, el) => el.style.display !== 'none').length > 0);
    });
  };
  applyFilter();
  $info.on('input.hsimArticles', '#hsim_ar_find', applyFilter);
  $info.on('click.hsimArticles', '#hsim_ar_close', () => closeSidePanel());
  $info.on('click.hsimArticles', '.hsim-article', async (e) => {
    const a = list.find(x => x.id === $(e.currentTarget).attr('data-id'));
    if (!a) return;
    const q = String($info.find('#hsim_ar_find').val() || '');
    try {
      const text = await readText(a.f);
      showText({ title: a.title, sub: [a.isNote ? '' : a.pen, sub(a), `${text.replace(/\s/g, '').length} 字`].filter(Boolean).join(' · '), text, act: 'articles', ns: 'hsimArticles', back: () => openArticlesPanel(q) });
    } catch (err) { toastr.error('读不出这篇: ' + err.message); }
  });
}
