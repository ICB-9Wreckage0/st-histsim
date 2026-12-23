// 审稿结果和史实包: 只读文件夹里格式固定的 JSON, 检查合格才显示。都不发给 AI, 也不改正文。
import { CATEGORY, CHECK, countQuote, EVIDENCE, hasQuote, LEVELS, parseFormat, SEVERITY } from './formats.js';
import { bindFolderBar, findDirFiles, findFile, keepCopy, readText, storedCopy } from './library.js';
import { closeSidePanel, showSidePanel } from './panel.js';
import { getData, saveData } from './storage.js';
import { ctx } from './tavern.js';
import { extractStoryText, parseDateRange } from './time.js';
import { escapeHtml } from './util.js';

export const REVIEW_DIR = '审稿结果';
export const FACTS_FILE = '史实包.json';

const attr = (s) => escapeHtml(s).replace(/"/g, '&quot;');
const ghost = 'background:rgba(var(--hsim-accent-rgb),0.15); color:var(--hsim-panel-text); box-shadow:none;';
const card = 'padding:8px 10px; margin-bottom:6px; border-radius:12px; background:rgba(var(--hsim-accent-rgb),0.07);';
const small = 'padding:4px 12px; margin:0; width:auto; font-size:0.82em;';
const dim = 'font-size:0.82em; opacity:0.75;';
const COLOR = { confirmed: '#ef4444', likely: '#d97706', pending: '#64748b' };
const pickBox = (why) => `<div style="${card}"><div style="font-size:0.85em;">${why}</div><button type="button" id="hsim_fd_pick" class="hsim-btn" style="${small} margin-top:6px; ${ghost}">📁 选文件夹</button><input type="file" id="hsim_fd_files" webkitdirectory multiple style="display:none;"></div>`;
const badBox = (name, errors) => `<div class="hsim-bad" style="${card} border:1px solid #d97706;"><b>${escapeHtml(name)}</b> 格式不对，没有采用<ul style="margin:4px 0 0; padding-left:18px; font-size:0.82em;">${errors.slice(0, 4).map(e => `<li>${escapeHtml(e)}</li>`).join('')}${errors.length > 4 ? `<li>还有 ${errors.length - 4} 处</li>` : ''}</ul></div>`;

/** 链接只放 http(s), 检查格式时已经挡过一次 */
const linkTo = (url, text) => `<a href="${attr(url)}" target="_blank" rel="noopener noreferrer" style="color:inherit; text-decoration:underline; word-break:break-all;">${escapeHtml(text)}</a>`;

function counts(issues) {
  return Object.keys(SEVERITY).map(k => [k, issues.filter(x => x.severity === k).length]).filter(x => x[1])
    .map(([k, n]) => `<span style="color:${COLOR[k]};">${SEVERITY[k]} ${n}</span>`).join(' · ');
}
/** 没查完、没查成, 都不能显示成"没有错误" */
function verdict(r) {
  if (r.status === 'failed') return '<span style="color:#d97706;">没审成</span>';
  const n = counts(r.issues), rest = r.status === 'partial' ? '有几项没查完' : '';
  return [n || (rest ? '查过的部分没发现错误' : '没发现错误'), rest].filter(Boolean).join(' · ');
}
const hideKey = (file, x) => `${file}|${x.title}|${x.patches[0].original}`;

async function loadReviews(ask) {
  const files = await findDirFiles(REVIEW_DIR, ask);
  if (!files) return null;
  const out = [];
  for (const f of files) {
    let r;
    try { r = parseFormat(await readText(f), 'review'); } catch (e) { r = { json: null, errors: ['读不出来: ' + e.message] }; }
    out.push({ name: f.name, time: f.time, json: r.json, errors: r.errors });
  }
  return out.sort((a, b) => b.time - a.time || b.name.localeCompare(a.name, 'zh', { numeric: true }));
}

const tabs = (now) => `<div style="display:flex; gap:8px; margin:-4px 0 12px;">${[['review', '审稿'], ['facts', '史实']].map(([k, t]) => `<button type="button" class="hsim-btn hsim-rv-tab" data-tab="${k}" style="${small} ${k === now ? '' : ghost}">${t}</button>`).join('')}</div>`;
const closeBtn = `<button type="button" id="hsim_rv_close" class="hsim-btn" style="${ghost}">✕ 关闭</button>`;

function bindCommon($info, reopen) {
  $info.off('.hsimReview');
  bindFolderBar($info, 'personas', reopen);
  $info.on('click.hsimReview', '.hsim-rv-tab', (e) => ($(e.currentTarget).attr('data-tab') === 'facts' ? openFactsPanel() : openReviewPanel()));
  $info.on('click.hsimReview', '#hsim_rv_close', () => closeSidePanel());
}

export async function openReviewPanel(ask = true) {
  const list = await loadReviews(ask);
  const good = (list || []).filter(r => !r.errors.length), bad = (list || []).filter(r => r.errors.length);
  const body = !list ? pickBox(`没有找到「${REVIEW_DIR}」文件夹。选它的上一层，或者再上一层。`)
    : (good.map(r => `<div class="hsim-review" data-name="${attr(r.name)}" style="${card} cursor:pointer;"><b>${escapeHtml(r.json.target.title)}</b>
        <div style="font-size:0.82em; margin-top:2px;">${verdict(r.json)}</div>
        <div style="${dim}">${escapeHtml([r.json.target.floor === null ? '' : `第 ${r.json.target.floor} 楼`, r.json.target.date].filter(Boolean).join(' · '))}</div></div>`).join('')
      + bad.map(r => badBox(r.name, r.errors)).join('')) || '<div style="opacity:0.6; padding:8px 0;">还没有审稿结果。</div>';
  const $info = showSidePanel(`<div class="hsim-panel hsim-scroll" style="max-height:60vh;"><h3>审稿${good.length ? ' · ' + good.length : ''}</h3>${tabs('review')}${body}${closeBtn}</div>`, 'review');
  bindCommon($info, () => openReviewPanel());
  $info.on('click.hsimReview', '.hsim-review', (e) => {
    const r = good.find(x => x.name === $(e.currentTarget).attr('data-name'));
    if (r) openReview(r);
  });
}

/** 引文到底在不在那一楼, 由程序对, 不信 AI 说的 */
function inFloor(floor, quote) {
  const m = (ctx().chat || [])[floor];
  if (!m) return 'none';
  return hasQuote(m.mes, quote) || hasQuote(extractStoryText(m.mes), quote) ? 'yes' : 'no';
}
const quoteMark = (floor, quote) => ({
  yes: '<span class="hsim-q-yes" style="color:#16a34a;">✓ 原句对得上</span>',
  no: '<span class="hsim-q-no" style="color:#d97706;">这一楼里没有这句话，可能引错了，或者已经改过</span>',
  none: '<span class="hsim-q-none" style="color:#d97706;">这个聊天没有这一楼</span>',
})[inFloor(floor, quote)];
/** 同一句话在一楼里出现几次, 改的时候别改错地方 */
function repeatNote(floor, quote) {
  const m = (ctx().chat || [])[floor], n = m ? countQuote(extractStoryText(m.mes), quote) : 0;
  return n > 1 ? `<br><span class="hsim-q-many" style="color:#d97706;">这句话在这一楼出现了 ${n} 次，改的时候看准是哪一处</span>` : '';
}
const jumpBtn = (n) => `<button type="button" class="hsim-btn hsim-jump" data-floor="${n}" style="${small} padding:1px 9px; ${ghost}">第 ${n} 楼</button>`;

async function openReview(r) {
  const j = r.json, data = await getData(), hidden = data.reviewHidden || [];
  const evidence = (e) => {
    const from = e.type === 'chat' ? jumpBtn(e.floor) : e.type === 'web' ? linkTo(e.where, e.where) : escapeHtml(e.where || EVIDENCE[e.type]);
    return `<li style="margin-bottom:5px;">${from} “${escapeHtml(e.quote)}”${e.type === 'chat' ? `<br>${quoteMark(e.floor, e.quote)}` : ''}</li>`;
  };
  const patch = (p, n, all) => `<div class="hsim-patch" data-n="${n}" style="margin-top:6px; padding-left:8px; border-left:2px solid rgba(var(--hsim-accent-rgb),0.4);">
        <div>原文${all > 1 ? ` ${n + 1}` : ''}：“${escapeHtml(p.original)}”</div>
        ${p.floor === null ? '' : `<div style="font-size:0.9em;">${p.floor === j.target.floor ? '' : jumpBtn(p.floor) + ' '}${quoteMark(p.floor, p.original)}${repeatNote(p.floor, p.original)}</div>`}
        ${p.replacement === null ? '' : `<div>改成：${p.replacement ? `“${escapeHtml(p.replacement)}”` : '删掉'}</div>${p.replacement ? `<button type="button" class="hsim-btn hsim-copy" style="${small} margin-top:4px; ${ghost}">复制改法</button>` : ''}`}
      </div>`;
  const order = Object.keys(SEVERITY);
  const items = j.issues.map((x, i) => ({ x, i, off: hidden.includes(hideKey(r.name, x)) })).sort((a, b) => a.off - b.off || order.indexOf(a.x.severity) - order.indexOf(b.x.severity) || a.i - b.i);
  const one = ({ x, i, off }) => `<details class="hsim-issue" data-i="${i}" ${off ? '' : 'open'} style="${card} ${off ? 'opacity:0.55;' : ''}">
      <summary style="cursor:pointer;"><b>${escapeHtml(x.title)}</b> <span style="font-size:0.8em; color:${COLOR[x.severity]};">${SEVERITY[x.severity]}</span> <span style="${dim}">${CATEGORY[x.category]}${off ? ' · 已忽略' : ''}</span></summary>
      <div style="font-size:0.88em; line-height:1.6; margin-top:6px;">
        <div>问题：${escapeHtml(x.reason)}</div>
        ${x.patches.map((p, n) => patch(p, n, x.patches.length)).join('')}
        ${x.evidence.length ? `<div style="margin-top:4px;">依据：</div><ul style="margin:2px 0 0; padding-left:18px;">${x.evidence.map(evidence).join('')}</ul>` : ''}
        ${x.affected.length ? `<div style="margin-top:4px;">改了会牵连：${x.affected.map(jumpBtn).join(' ')}</div>` : ''}
        <div style="display:flex; gap:8px; margin-top:8px;">
          <button type="button" class="hsim-btn hsim-hide" style="${small} ${ghost}">${off ? '恢复' : '忽略'}</button></div>
      </div></details>`;
  const $info = showSidePanel(`<div class="hsim-panel hsim-scroll" style="max-height:60vh;">
      <button type="button" class="hsim-btn hsim-rv-back" style="${small} margin:0 0 10px; ${ghost}">← 返回</button>
      <h3>${escapeHtml(j.target.title)}</h3>
      <div style="font-size:0.85em; margin-bottom:10px;">${verdict(j)}${j.target.floor === null ? '' : ' ' + jumpBtn(j.target.floor)}</div>
      ${items.map(one).join('')}
      <div style="${card} font-size:0.82em; line-height:1.7;">${Object.keys(CATEGORY).map(k => `<div style="display:flex;"><span style="flex:1;">${CATEGORY[k]}</span><span style="${j.checks[k] === 'checked' ? '' : 'color:#d97706;'}">${CHECK[j.checks[k]]}</span></div>`).join('')}
        ${j.limits.length ? `<ul style="margin:6px 0 0; padding-left:18px;">${j.limits.map(x => `<li>${escapeHtml(x)}</li>`).join('')}</ul>` : ''}</div>
    </div>`, 'review');
  $info.off('.hsimReview');
  const on = (sel, fn) => $info.on('click.hsimReview', sel, async (e) => { e.preventDefault(); try { await fn(e); } catch (err) { toastr.error(err.message); } });
  const issueOf = (e) => j.issues[Number($(e.currentTarget).closest('.hsim-issue').attr('data-i'))];
  on('.hsim-rv-back', () => openReviewPanel());
  on('.hsim-jump', (e) => jumpTo(Number($(e.currentTarget).attr('data-floor'))));
  on('.hsim-copy', async (e) => { await copy(issueOf(e).patches[Number($(e.currentTarget).closest('.hsim-patch').attr('data-n'))].replacement); toastr.success('改法已复制'); });
  on('.hsim-hide', async (e) => {
    const k = hideKey(r.name, issueOf(e)), d = await getData(), had = (d.reviewHidden || []).includes(k);
    d.reviewHidden = had ? d.reviewHidden.filter(x => x !== k) : [...(d.reviewHidden || []), k];
    await saveData(d);
    openReview(r);
  });
}

async function copy(text) {
  try { await navigator.clipboard.writeText(text); } catch (e) {
    const $t = $('<textarea style="position:fixed; opacity:0;">').val(text).appendTo('body');
    $t[0].select();
    const ok = document.execCommand('copy');
    $t.remove();
    if (!ok) throw new Error('浏览器不让复制，请手动选中');
  }
}
async function jumpTo(n) {
  const find = () => document.querySelector(`#chat .mes[mesid="${n}"]`);
  if (!(ctx().chat || [])[n]) { toastr.warning('这个聊天没有这一楼'); return; }
  if (!find()) { // 很早的楼层还没显示出来, 让酒馆自己跳过去
    const run = ctx().executeSlashCommandsWithOptions;
    if (run) await run(`/chat-jump ${n}`);
  }
  const el = find();
  if (!el) { toastr.info(`第 ${n} 楼还没加载出来，往上翻到它再点一次`); return; }
  el.scrollIntoView({ block: 'start' });
}

/* ---------- 史实 ---------- */
/** 读史实包。新文件不合格就继续用上一份合格的 */
export async function loadFacts(ask) {
  const f = await findFile(FACTS_FILE, ask), old = await storedCopy('facts');
  if (!f) return { found: false, json: old || null, errors: [] };
  let r;
  try { r = parseFormat(await readText(f), 'facts'); } catch (e) { r = { json: null, errors: ['读不出来: ' + e.message] }; }
  if (r.errors.length) return { found: true, json: old || null, errors: r.errors };
  await keepCopy('facts', r.json);
  return { found: true, json: r.json, errors: [] };
}
export async function openFactsPanel(ask = true) {
  const { found, json, errors } = await loadFacts(ask);
  const range = parseDateRange((await getData()).currentDate), day = range && range.min === range.max ? range.min : '';
  const facts = json ? json.facts : [], people = [...new Set(facts.map(f => f.who))];
  const row = (f) => `<li style="margin-bottom:5px;">${escapeHtml(f.from === f.to ? f.from : `${f.from} 至 ${f.to}`)}　<b>${escapeHtml(f.place)}</b>
      ${f.level === 'unknown' ? '' : `<span style="opacity:0.75;">${LEVELS[f.level]}</span>`}${f.event === '未找到' ? '' : `<br>${escapeHtml(f.event)}`}
      ${f.sources.length ? `<br><span style="opacity:0.8;">${f.sources.map(s => linkTo(s.url, s.title)).join('；')}</span>` : ''}</li>`;
  const one = (who) => {
    const mine = facts.filter(f => f.who === who).sort((a, b) => a.from.localeCompare(b.from));
    const now = day ? mine.filter(f => f.from <= day && day <= f.to) : [];
    // 写着这一天的记录可能不止一条: 取覆盖日期最短的, 它最具体
    now.sort((a, b) => (Date.parse(a.to) - Date.parse(a.from)) - (Date.parse(b.to) - Date.parse(b.from)));
    const last = day && !now.length ? mine.filter(f => f.to < day && f.place !== '未找到').sort((a, b) => b.to.localeCompare(a.to))[0] : null;
    return `<details class="hsim-fact" style="${card}"><summary style="cursor:pointer;"><b>${escapeHtml(who)}</b>${day ? ` <span style="${dim}">${now.length ? (now[0].level === 'unknown' ? '这段时间在哪未找到' : `${escapeHtml(now[0].place)} · ${LEVELS[now[0].level]}`) : last ? `这一天没有记录；${last.to} 在${escapeHtml(last.place)}` : '这一天没有记录'}</span>` : ''}</summary>
      <ul style="margin:6px 0 0; padding-left:18px; font-size:0.84em; line-height:1.55;">${mine.map(row).join('')}</ul></details>`;
  };
  const $info = showSidePanel(`<div class="hsim-panel hsim-scroll" style="max-height:60vh;"><h3>史实${people.length ? ' · ' + people.length + ' 人' : ''}</h3>${tabs('facts')}
      ${errors.length ? badBox(FACTS_FILE, errors) + (json ? '<div style="font-size:0.85em; margin-bottom:8px;">下面是上一次读到的合格内容。</div>' : '') : ''}
      ${!found ? pickBox(`没有找到 ${FACTS_FILE}。选它所在的文件夹，或者上一层。${json ? '下面是上一次读到的内容。' : ''}`) : ''}
      ${people.length ? `<div style="${dim} margin-bottom:8px;">${day ? `剧情这一天是 ${day}。` : ''}史实更新到 ${escapeHtml(json.updated)}。只给你看，还不发给 AI。</div>` : ''}
      ${people.map(one).join('')}${closeBtn}</div>`, 'review');
  bindCommon($info, () => openFactsPanel());
}
