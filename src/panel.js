import { CHANGE_TYPE_LABEL, STAGE_LABEL, TYPE_ICON, TYPE_LABEL_CN, TYPE_STAGE_HINT, getActiveTemplate, getTemplatePresets } from './constants.js';
import { openFigureActionsDialog } from './dialogs.js';
import { rerollFigure, splitAgeAppearance } from './figures.js';
import { openArticlesPanel } from './articles.js';
import { openReviewPanel } from './review-panel.js';
import { openLettersPanel } from './letters.js';
import { openPersonaPanel } from './personas-panel.js';
import { busy, lastError, runUpdate } from './main.js';
import { openSettings } from './settings-panel.js';
import { cardKey, ownerOf } from './personas.js';
import { currentScene, missingFigures, presentFigures, sameName } from './scene.js';
import { getData, getSettings, saveData } from './storage.js';
import { ctx } from './tavern.js';
import { HSIM_STYLES } from './styles.js';
import { openTemplateSettings } from './template-panel.js';
import { bucketTimeline } from './time.js';
import { openNotYetDialog } from './timeline-panel.js';
import { escapeHtml } from './util.js';

/**
 * 交互形态: 一个可拖拽的圆形胶囊按钮常驻屏幕一角。
 * 点击(非拖拽)展开: 弹出一排卫星小圆按钮(状态/作品/锁/设置/更新/清空)。
 * 其中"状态"按钮再点一下, 在旁边滑出一个信息面板, 展示各人物现况摘要。
 * 点击主按钮或面板外区域可收起。
 */
export const ISLAND_STYLES = `
<style>
:root {
  --hsim-accent: #a855f7;
  --hsim-accent-dark: #7e22ce;
  --hsim-accent-light: #c084fc;
  --hsim-accent-text: #c084fc;
  --hsim-accent-rgb: 168,85,247;
  --hsim-panel-bg: rgba(30,30,35,0.94);
  --hsim-panel-text: #e5e5e5;
  --hsim-sat-bg: rgba(45,45,50,0.95);
  --hsim-sat-text: #f0f0f0;
  --hsim-input-bg: rgba(255,255,255,0.08);
}
body.hsim-theme-light {
  --hsim-panel-bg: rgba(255,255,255,0.97);
  --hsim-panel-text: #2a2a2a;
  --hsim-sat-bg: rgba(255,255,255,0.97);
  --hsim-sat-text: #2a2a2a;
  --hsim-input-bg: rgba(0,0,0,0.045);
}
#hsim-island {
  position: fixed;
  top: 140px;
  right: 16px;
  z-index: 9999;
  width: 44px;
  height: 44px;
  user-select: none;
  -webkit-user-select: none;
  touch-action: none;
}
#hsim-island.hsim-hidden { display: none; }
.hsim-island-main {
  position: absolute;
  top: 0; left: 0;
  width: 44px; height: 44px; border-radius: 50%;
  background: linear-gradient(135deg, var(--hsim-accent-light), var(--hsim-accent));
  color: #fff; display: flex; align-items: center; justify-content: center;
  font-size: 20px; cursor: grab;
  box-shadow: 0 4px 14px rgba(var(--hsim-accent-rgb),0.5);
  transition: box-shadow .2s ease;
  z-index: 2;
  box-sizing: border-box;
}
.hsim-island-main:active { cursor: grabbing; }
.hsim-island-icon {
  display: inline-block;
  transition: transform .2s ease;
}
body.hsim-theme-light .hsim-island-icon {
  filter: drop-shadow(1px 0 0 #fff) drop-shadow(-1px 0 0 #fff) drop-shadow(0 1px 0 #fff) drop-shadow(0 -1px 0 #fff);
}
#hsim-island.expanded .hsim-island-main { box-shadow: 0 6px 18px rgba(var(--hsim-accent-rgb),0.65); }
#hsim-island.expanded .hsim-island-icon { transform: rotate(90deg); }
.hsim-island-sats {
  position: absolute;
  bottom: 50px; /* 默认: 主按钮上方展开 */
  left: 5px;    /* (44px主按钮宽度 - 34px卫星按钮宽度) / 2, 居中对齐 */
  display: flex; flex-direction: column-reverse; align-items: center; gap: 6px;
  max-height: 0; overflow: hidden; opacity: 0;
  transition: max-height .28s cubic-bezier(0.34,1.56,0.64,1), opacity .2s ease, top .22s ease, bottom .22s ease;
  z-index: 1;
}
/* 主按钮离屏幕顶部太近时(JS 动态加这个类), 改成向下展开, 避免弹出去被截断 */
#hsim-island.sats-below .hsim-island-sats {
  bottom: auto;
  top: 50px;
  flex-direction: column;
}
#hsim-island.expanded .hsim-island-sats { max-height: 320px; opacity: 1; overflow: visible; }
.hsim-island-sat {
  position: relative;
  width: 34px; height: 34px; border-radius: 50%;
  background: var(--hsim-sat-bg);
  border: 1px solid rgba(var(--hsim-accent-rgb),0.35);
  color: var(--hsim-sat-text);
  display: flex; align-items: center; justify-content: center;
  font-size: 15px; cursor: pointer; box-shadow: 0 2px 8px rgba(0,0,0,0.15);
  transition: transform .15s ease, background .15s ease;
  flex-shrink: 0;
}
.hsim-island-sat:hover { transform: scale(1.12); background: rgba(var(--hsim-accent-rgb),0.15); }
.hsim-island-sat.active { background: var(--hsim-accent); color: #fff; }
/* 自定义即时提示条: 纯 CSS :hover 触发, 没有原生 title 的延迟;
   放在按钮左侧, 不会盖住上下相邻的按钮 */
.hsim-island-tip {
  position: absolute;
  right: 48px;
  top: 50%;
  transform: translateY(-50%);
  background: rgba(20,20,24,0.92);
  color: #fff;
  font-size: 11px;
  line-height: 1.4;
  padding: 4px 9px;
  border-radius: 6px;
  white-space: nowrap;
  opacity: 0;
  pointer-events: none;
  transition: opacity .1s ease;
  z-index: 10;
  box-shadow: 0 2px 8px rgba(0,0,0,0.25);
}
.hsim-island-sat:hover .hsim-island-tip,
.hsim-island-main:hover .hsim-island-tip { opacity: 1; }
/* 主按钮的两句提示按展开状态切换: 收起时悬浮显示功能名, 展开后悬浮显示"点击收起" */
.hsim-tip-collapse { display: none; }
#hsim-island.expanded .hsim-tip-default { display: none; }
#hsim-island.expanded .hsim-tip-collapse { display: block; }
.hsim-island-info {
  position: fixed;
  width: 340px; max-width: 85vw; max-height: 70vh;
  background: var(--hsim-panel-bg);
  backdrop-filter: blur(8px);
  border: 1px solid rgba(var(--hsim-accent-rgb),0.35);
  border-radius: 14px;
  box-shadow: 0 12px 30px rgba(0,0,0,0.35);
  color: var(--hsim-panel-text);
  font-size: 0.85em; line-height: 1.6;
  overflow-y: auto; padding: 10px 12px;
  user-select: text;
  opacity: 0; transform: translateY(6px) translateX(8px) scale(0.94);
  pointer-events: none;
  transition: opacity .22s ease, transform .28s cubic-bezier(0.34,1.56,0.64,1);
  z-index: 9998;
}
.hsim-island-info.visible { opacity: 1; transform: translateY(0) translateX(0) scale(1); pointer-events: auto; }
.hsim-island-info::-webkit-scrollbar { width: 4px; }
.hsim-island-info::-webkit-scrollbar-thumb { background: rgba(var(--hsim-accent-rgb),0.4); border-radius: 10px; }
.hsim-card {
  border: 1px solid rgba(var(--hsim-accent-rgb),0.25);
  border-radius: 10px;
  padding: 10px 12px;
  margin-bottom: 10px;
  background: rgba(var(--hsim-accent-rgb),0.05);
  position: relative;
}
.hsim-card:last-child { margin-bottom: 0; }
.hsim-card-header { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; padding-bottom: 6px; border-bottom: 1px solid rgba(var(--hsim-accent-rgb),0.2); }
.hsim-card-toggle { font-size: 0.8em; opacity: 0.6; cursor: pointer; transition: transform .15s ease; display: inline-block; }
.hsim-card-name-toggle { cursor: pointer; }
.hsim-card.collapsed .hsim-card-toggle { transform: rotate(-90deg); }
.hsim-card-body { overflow: hidden; transition: max-height .3s ease, opacity .25s ease; opacity: 1; }
.hsim-card.collapsed .hsim-card-body { opacity: 0; }
.hsim-card-name { font-weight: 700; color: var(--hsim-accent-text); font-size: 1.05em; }
.hsim-card-tag { font-size: 0.78em; background: rgba(56,189,248,0.18); color: #38bdf8; padding: 2px 8px; border-radius: 10px; }
.hsim-card-tag-lock { background: rgba(239,68,68,0.18); color: #f87171; }
.hsim-stage-hint { font-size: 0.72em; opacity: 0.55; cursor: help; border: 1px solid currentColor; border-radius: 50%; width: 14px; height: 14px; display: inline-flex; align-items: center; justify-content: center; line-height: 1; }
.hsim-stage-hint:hover { opacity: 0.9; }
.hsim-anchor { margin-bottom: 10px; padding: 8px 12px; border: 1px dashed rgba(var(--hsim-accent-rgb),0.35); border-radius: 10px; background: rgba(var(--hsim-accent-rgb),0.06); }
.hsim-anchor-value { margin-top: 2px; font-weight: 600; }
.hsim-section-title { font-weight: 700; color: var(--hsim-accent-text); font-size: 0.82em; margin: 10px 0 4px; opacity: 0.9; }
.hsim-card-divider { border: none; border-top: 1px dashed rgba(var(--hsim-accent-rgb),0.25); margin: 12px 0; }
.hsim-section-title:first-of-type { margin-top: 0; }
.hsim-section-forbid { color: #f87171; }
.hsim-kv { line-height: 1.55; }
.hsim-kv-key { opacity: 0.75; }
.hsim-history-item { line-height: 1.55; opacity: 0.68; }
.hsim-change-tag { display: inline-block; font-size: 0.85em; padding: 0 6px; border-radius: 8px; background: rgba(var(--hsim-accent-rgb),0.2); color: var(--hsim-accent-text); font-weight: 600; opacity: 1; }
.hsim-change-tag-forbid { background: rgba(239,68,68,0.18); color: #f87171; }
.hsim-history-floor { opacity: 0.5; font-size: 0.85em; }
.hsim-card-field { margin-top: 5px; line-height: 1.55; }
.hsim-card-field:first-of-type { margin-top: 0; }
.hsim-field-label { font-weight: 700; margin-right: 2px; }
.hsim-forbid-item { line-height: 1.55; color: #fca5a5; }
.hsim-forbid-asof { font-size: 0.82em; opacity: 0.7; margin-bottom: 4px; }
.hsim-forbid-warn { margin-top: 4px; font-size: 0.82em; font-style: italic; opacity: 0.85; }
.hsim-spoiler { margin-top: 4px; }
.hsim-spoiler summary {
  cursor: pointer;
  font-weight: 700;
  font-size: 0.85em;
  color: var(--hsim-accent-text);
  list-style: none;
  user-select: none;
  padding: 4px 0;
}
.hsim-spoiler summary::-webkit-details-marker { display: none; }
.hsim-spoiler[open] summary { color: var(--hsim-accent-text); }
.hsim-spoiler-forbid-summary { color: #f87171 !important; }
.hsim-spoiler[open] .hsim-spoiler-forbid-summary { color: #fca5a5 !important; }
.hsim-spoiler-happened { color: #4ade80 !important; }
.hsim-spoiler[open] .hsim-spoiler-happened { color: #86efac !important; }
.hsim-spoiler-recent { color: #38bdf8 !important; }
.hsim-spoiler[open] .hsim-spoiler-recent { color: #7dd3fc !important; }
.hsim-spoiler-turning { color: #fb923c !important; }
.hsim-spoiler[open] .hsim-spoiler-turning { color: #fdba74 !important; }
.hsim-spoiler-body { padding: 6px 0 2px 4px; border-left: 2px solid rgba(var(--hsim-accent-rgb),0.25); margin-left: 2px; }
.hsim-reroll-btn {
  margin-top: 8px;
  background: rgba(var(--hsim-accent-rgb),0.15);
  border: 1px solid rgba(var(--hsim-accent-rgb),0.35);
  color: var(--hsim-panel-text);
  border-radius: 8px;
  padding: 3px 10px;
  font-size: 0.78em;
  cursor: pointer;
  transition: background .15s ease;
}
.hsim-reroll-btn:hover { background: rgba(var(--hsim-accent-rgb),0.3); }
.hsim-reroll-btn:disabled { opacity: 0.5; cursor: default; }
.hsim-island-empty { opacity: 0.6; text-align: center; padding: 10px 0; }
</style>
`;

let awayOpen = false; // 「不在场」那一栏是不是展开着

/** 自动更新开没开、读到哪、还差几楼。没更新时一眼能看出原因 */
function updateLineHtml(data, s) {
  const last = data.lastFloor ?? -1;
  const waiting = (ctx().chat || []).filter((m, i) => i > last && m && !m.is_user && !m.is_system && !(m.extra && (m.extra.bbs_omit || m.extra.type === 'narrator'))).length;
  const read = last >= 0 ? `已读到第 ${last} 楼` : '还没读过剧情';
  const state = busy ? '正在更新…'
    : !s.enabled ? '<span style="color:#fbbf24;">自动更新关着，在 ⚙️ 里打开总开关</span>'
      : `${read}，再写 ${Math.max(1, s.interval - waiting)} 楼自动更新`;
  return `<div class="hsim-upd" style="font-size:0.78em; opacity:0.8; margin-top:4px;">${state}</div>`
    + (lastError && !busy ? `<div style="font-size:0.78em; color:#f87171; margin-top:2px;">上次更新失败：${escapeHtml(lastError.slice(0, 160))}</div>` : '');
}

export function buildFloatBodyHtml(data, s) {
  const names = Object.keys(data.figures || {});
  if (!names.length) return `<div class="hsim-island-empty">还没有记录任何人的状态<br>写几轮剧情或点▶️"立即更新"${updateLineHtml(data, s)}</div>`;
  const presets = getTemplatePresets(s);
  const scene = currentScene();
  const here = scene.known ? presentFigures(data, scene.names) : names;
  const away = names.filter(n => !here.includes(n));
  const me = [ownerOf({}), ...((s.personas || {})[cardKey()] || []).map(ownerOf)]; // 你自己不用列
  const others = scene.names.filter(n => !/^[我你]$/.test(n) && !me.some(x => sameName(n, x)));

  const missing = scene.known ? missingFigures(data, scene.names, (s.personas || {})[cardKey()] || []) : [];

  const anchorHtml = `
    <div class="hsim-anchor">
      <div class="hsim-section-title">【时间锚点】</div>
      <div class="hsim-anchor-value">当前：${data.currentDate ? escapeHtml([data.currentDate, data.currentTime].filter(Boolean).join(' ')) : '未知(楼层里还没有时间标记)'}</div>
      ${data.currentDate ? `<div style="font-size:0.78em; opacity:0.65; margin-top:2px;">${({ bbs: `自动读取自第 ${data.dateFloor} 楼(柏宝书时间标签)`, header: `自动读取自第 ${data.dateFloor} 楼(时间栏)`, ai: 'AI 从剧情推断, 楼层里没有时间标记' })[data.dateSource] || '手动设定'}</div>` : ''}
      ${data.dateSkipped ? `<div style="font-size:0.78em; color:#fbbf24; margin-top:2px;">已忽略疑似作品里的时间：${escapeHtml(data.dateSkipped)}</div>` : ''}
      <div class="hsim-scene" style="font-size:0.85em; margin-top:4px;">${scene.known ? `在场：${others.length ? escapeHtml(others.join('、')) : '没有别人'}` : '<span style="color:#fbbf24;">最新一楼没有状态栏，认不出谁在场，先全部列出</span>'}</div>
      ${missing.length ? `<div class="hsim-missing" style="font-size:0.78em; color:#fbbf24; margin-top:2px;">还没有记录：${escapeHtml(missing.join('、'))}。点 ▶️ 立即更新</div>` : ''}
      ${updateLineHtml(data, s)}
    </div>`;

  const cardHtml = (n) => {
    const f = data.figures[n];
    const icon = TYPE_ICON[f.type] || '👤';
    const typeLabel = TYPE_LABEL_CN[f.type] || f.type || '未知';
    const template = getActiveTemplate(s, f.templatePresetId);
    const activePresetId = (f.templatePresetId && presets.some(p => p.id === f.templatePresetId)) ? f.templatePresetId : 'default';

    // 【历史人物：XXX】基础信息
    const { age: fixedAge, appearance: fixedAppearance } = splitAgeAppearance(f.age, f.appearance);
    const stageHintSpan = `<span class="hsim-stage-hint" title="${escapeHtml(TYPE_STAGE_HINT[f.type] || TYPE_STAGE_HINT.Other)}">?</span>`;
    const baseRows = [
      ['年龄', fixedAge],
      ['外表', fixedAppearance],
      ['身份', typeLabel],
      ['所在地', f.location],
      ['当前创作阶段', (STAGE_LABEL[f.stage] || f.stage) ? `${STAGE_LABEL[f.stage] || f.stage} ${stageHintSpan}` : ''],
      ['当前处境', f.occupation_status],
    ].filter(([, v]) => v);
    const baseHtml = baseRows.length
      ? baseRows.map(([k, v]) => `<div class="hsim-kv"><span class="hsim-kv-key">${escapeHtml(k)}：</span>${k === '当前创作阶段' ? v : escapeHtml(v)}</div>`).join('')
      : `<div class="hsim-kv" style="opacity:0.55;">暂无基础信息记录</div>`;

    // 用"当前时间锚点"对 f.past + f.not_yet 统一重新分桶, 逻辑见 bucketTimeline。
    const { past: pastBucket, future: futureBucket, recent: recentYearItems, anchorText: anchorDate } = bucketTimeline(f, data.currentDate);
    const fmtDate = (it) => (it.type === 'habit' && it.until) ? `${it.date || '日期不详'} ~ ${it.until}` : (it.date || '日期不详');

    // 【已经发生】: 重新分桶后的过去事件+过去怪癖(带起止时间) + 现在有的癖好(剧情文本提取)。
    // 不再显示"最近变化"(剧情自动记录的变化日志)——只放"搜索到的真实生平"这一层。
    const pastHtml = pastBucket.length
      ? pastBucket.map(it => `<div class="hsim-history-item">· [${escapeHtml(fmtDate(it))}] ${it.change_type ? `<span class="hsim-change-tag">🔄 ${escapeHtml(CHANGE_TYPE_LABEL[it.change_type] || it.change_type)}</span> ` : ''}${escapeHtml(it.content)}</div>`).join('')
      : `<div class="hsim-history-item" style="opacity:0.55;">尚未生成，可用🕰️"生成历史时间线"基于真实史料补充</div>`;
    const historyHtml = pastHtml;

    // 【最近一年】: 从 pastBucket 里挑出日期落在"锚点往前推12个月"到"锚点"这个区间的条目,
    // 单独摆出来, 方便一眼看到"最近具体发生了什么", 不用在【已经发生】的整段概览里大海捞针。
    const recentYearHtml = recentYearItems.length
      ? recentYearItems.map(it => `<div class="hsim-history-item">· [${escapeHtml(fmtDate(it))}] ${it.change_type ? `<span class="hsim-change-tag">🔄 ${escapeHtml(CHANGE_TYPE_LABEL[it.change_type] || it.change_type)}</span> ` : ''}${escapeHtml(it.content)}</div>`).join('')
      : `<div class="hsim-history-item" style="opacity:0.55;">${anchorDate ? '暂无这个区间的细节记录, 可用🕰️"生成历史时间线"补充(提示词已经会专门要求这一年写密一点)' : '需要先有"当前时间锚点"(剧情提到具体时间, 或"生成历史时间线"时填的基准时间)才能算出"最近一年"是哪个区间'}</div>`;

    // 【转变时间线】: 从 pastBucket 里挑出标了 change_type 的条目——只从"已经发生"里挑,
    // 保证不会提前透出未来才会发生的转折(那些留在【时间禁区】里)。
    const turningPoints = pastBucket.filter(it => it.change_type);
    const turningPointsHtml = turningPoints.length
      ? turningPoints.map(it => `<div class="hsim-history-item">· [${escapeHtml(it.date || '日期不详')}] <span class="hsim-change-tag">${escapeHtml(CHANGE_TYPE_LABEL[it.change_type] || it.change_type)}</span> ${escapeHtml(it.content)}</div>`).join('')
      : `<div class="hsim-history-item" style="opacity:0.55;">尚未识别出明确的转折点, 可用🕰️"生成历史时间线"补充</div>`;

    // 【当前】走自定义模板(状态模板里配置), 支持一键重抽; 勾选了但还没内容的字段显示 -- 提示可以去重抽
    const currentHtml = template.map(item => {
      const val = f[item.key];
      return `<div class="hsim-card-field"><span class="hsim-field-label" style="color:${escapeHtml(item.color || '#a855f7')}">${escapeHtml(item.icon || '')} ${escapeHtml(item.label)}：</span>${val ? escapeHtml(val) : '<span style="opacity:0.5;">--</span>'}</div>`;
    }).join('') || `<div class="hsim-card-field" style="opacity:0.55;">(模板里的字段暂无内容)</div>`;

    // 【时间禁区】: 重新分桶后的未来事件+未来怪癖(带起止时间), 默认折叠防剧透
    let forbidBodyHtml;
    if (futureBucket.length) {
      const items = futureBucket.map(it => `<div class="hsim-forbid-item">· [${escapeHtml(fmtDate(it))}${it.unsure ? ' · 日期不确定' : ''}] ${it.change_type ? `<span class="hsim-change-tag hsim-change-tag-forbid">🔄 ${escapeHtml(CHANGE_TYPE_LABEL[it.change_type] || it.change_type)}</span> ` : ''}${escapeHtml(it.content)}</div>`).join('');
      const reliableNote = f.not_yet_reliable === false
        ? `<div class="hsim-forbid-warn" style="color:#fbbf24;">⚠️ AI 对该人物史料把握不足${f.not_yet_note ? '：' + escapeHtml(f.not_yet_note) : ''}，以上仅供参考请人工核对。</div>`
        : '';
      forbidBodyHtml = `${f.not_yet_as_of ? `<div class="hsim-forbid-asof">基准时间点：${escapeHtml(f.not_yet_as_of)}</div>` : ''}${items}${reliableNote}<div class="hsim-forbid-warn">以上内容不得作为人物当前记忆、观点、行动依据。</div>`;
    } else {
      forbidBodyHtml = `<div class="hsim-forbid-item" style="opacity:0.55;">尚未生成，可用🕰️"生成历史时间线"基于真实史料补充(虚构人物可以用"编辑字段"手动填写)</div>`;
    }

    return `
      <div class="hsim-card">
        <div class="hsim-card-header">
          <span class="hsim-card-toggle" data-name="${escapeHtml(n)}" title="点击收起/展开详细内容">▾</span>
          <span class="hsim-card-name hsim-card-name-toggle" data-name="${escapeHtml(n)}" title="点击收起/展开详细内容">${icon} ${escapeHtml(n)}</span>
          ${presets.length > 1 ? `
          <span style="position:relative; display:inline-flex; width:22px; height:22px;">
            <button type="button" class="hsim-btn-circle hsim-preset-btn" title="切换这个人物用哪个模板版本(当前: ${escapeHtml((presets.find(p => p.id === activePresetId) || {}).name || '默认版本')})" style="width:22px; height:22px; font-size:0.7em;">📋</button>
            <select class="hsim-preset-select" data-name="${escapeHtml(n)}" style="position:absolute; inset:0; width:22px; height:22px; opacity:0; cursor:pointer; border:none; padding:0;">
              ${presets.map(p => `<option value="${escapeHtml(p.id)}" ${p.id === activePresetId ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
            </select>
          </span>` : ''}
          <span class="hsim-card-tag">${STAGE_LABEL[f.stage] || f.stage || '未知'}</span>
          ${futureBucket.length ? `<span class="hsim-card-tag hsim-card-tag-lock">🔒 ${futureBucket.length}</span>` : ''}
          ${f.not_yet_locked ? `<span class="hsim-card-tag" style="background:rgba(34,197,94,0.18); color:#4ade80;">🔐 已锁定</span>` : ''}
          <button type="button" class="hsim-btn-circle hsim-fig-menu-btn" data-name="${escapeHtml(n)}" title="编辑/合并/删除这个人物" style="width:22px; height:22px; font-size:0.75em; margin-left:auto;">⋮</button>
        </div>

        <div class="hsim-card-body" data-name="${escapeHtml(n)}">
          ${baseHtml}
          <button type="button" class="hsim-reroll-btn hsim-reroll-base-btn" data-name="${escapeHtml(n)}" title="重新生成外表/当前处境这两项描述性内容(年龄/所在地/当前创作阶段不受影响，阶段只能靠剧情推进来更新)">🎲 重抽"外表/处境"</button>

          <div class="hsim-card-divider"></div>
          ${currentHtml}
          <button type="button" class="hsim-reroll-btn" data-name="${escapeHtml(n)}" title="重新生成上面【当前】里的内容">🎲 重抽"当前"</button>

          <details class="hsim-spoiler" style="margin-top:10px;">
            <summary class="hsim-spoiler-happened">▶ 【已经发生】· ${pastBucket.length}</summary>
            <div class="hsim-spoiler-body">${historyHtml}</div>
          </details>

          <details class="hsim-spoiler" style="margin-top:10px;">
            <summary class="hsim-spoiler-recent">▶ 【最近一年】· ${recentYearItems.length}</summary>
            <div class="hsim-spoiler-body">${recentYearHtml}</div>
          </details>

          <details class="hsim-spoiler" style="margin-top:10px;">
            <summary class="hsim-spoiler-turning">▶ 【转变时间线】· ${turningPoints.length}</summary>
            <div class="hsim-spoiler-body">${turningPointsHtml}</div>
          </details>

          <details class="hsim-spoiler" style="margin-top:10px;">
            <summary class="hsim-spoiler-forbid-summary">▶ 【时间禁区】· ${futureBucket.length}</summary>
            <div class="hsim-spoiler-body">${forbidBodyHtml}</div>
          </details>
        </div>
      </div>`;
  };

  return anchorHtml
    + (here.map(cardHtml).join('') || '<div class="hsim-island-empty">在场的人还没有创作状态记录</div>')
    + (away.length ? `<details class="hsim-spoiler hsim-away" ${awayOpen ? 'open' : ''}><summary>▶ 不在场 · ${away.length} 人</summary>${away.map(cardHtml).join('')}</details>` : '');
}

export let hsimIslandBuilt = false;

// 本脚本实例是否已建立过悬浮岛(每个脚本实例各自独立, 不看DOM里有没有)
export function ensureFloatPanel() {
  if (hsimIslandBuilt) return; // 本实例已经建过, 不重复建(避免拖拽位置/展开状态被重置)
  $('#hsim-island').remove();
  $('.hsim-island-info').remove();
  try {
    $('body').append(ISLAND_STYLES);
    if (!document.getElementById('hsim-shared-styles')) {
      $('body').append(`<div id="hsim-shared-styles" style="display:none;">${HSIM_STYLES}</div>`);
    }

    const $island = $(`
      <div id="hsim-island">
        <div class="hsim-island-sats">
          <button type="button" class="hsim-island-sat" data-act="view">📖<span class="hsim-island-tip">查看状态</span></button>
          <button type="button" class="hsim-island-sat" data-act="letters">✉️<span class="hsim-island-tip">书信</span></button>
          <button type="button" class="hsim-island-sat" data-act="articles">📚<span class="hsim-island-tip">文章</span></button>
          <button type="button" class="hsim-island-sat" data-act="personas">🎭<span class="hsim-island-tip">马甲</span></button>
          <button type="button" class="hsim-island-sat" data-act="review">🔍<span class="hsim-island-tip">审稿、史实</span></button>
          <button type="button" class="hsim-island-sat" data-act="template">🧩<span class="hsim-island-tip">自定义模板</span></button>
          <button type="button" class="hsim-island-sat" data-act="notyet">🕰️<span class="hsim-island-tip">生成历史时间线</span></button>
          <button type="button" class="hsim-island-sat" data-act="settings">⚙️<span class="hsim-island-tip">设置</span></button>
          <button type="button" class="hsim-island-sat" data-act="run">▶️<span class="hsim-island-tip">立即更新</span></button>
        </div>
        <div class="hsim-island-main"><span class="hsim-island-icon">🎨</span><span class="hsim-island-tip hsim-tip-default">历史模拟器</span><span class="hsim-island-tip hsim-tip-collapse">点击收起</span></div>
      </div>
    `);
    const $info = $(`<div class="hsim-island-info"><div class="hsim-island-empty">加载中...</div></div>`);
    $('body').append($island).append($info);

    const $main = $island.find('.hsim-island-main');
    const $viewBtn = $island.find('[data-act="view"]');

    const collapseAll = () => {
      $island.removeClass('expanded');
      $info.removeClass('visible');
      $viewBtn.removeClass('active');
    };
    const showInfo = async () => {
      const data = await getData();
      const s = await getSettings();
      showSidePanel(buildFloatBodyHtml(data, s), 'view');
    };

    // 一键重抽按钮(信息面板内, 事件委托) —— 只针对【当前】模板字段那个按钮, 排掉下面"重抽外表/处境"那个
    $info.on('click', '.hsim-reroll-btn:not(.hsim-reroll-base-btn)', async (e) => {
      e.stopPropagation();
      const $btn = $(e.currentTarget);
      const name = $btn.data('name');
      if (!name) return;
      const oldText = $btn.text();
      $btn.prop('disabled', true).text('🎲 生成中...');
      await rerollFigure(String(name));
      const s = await getSettings();
      const data = await getData();
      showSidePanel(buildFloatBodyHtml(data, s), 'view'); // 重新渲染整个面板, 顺带恢复按钮可点击状态
    });

    // "重抽外表/处境"按钮: 只重生成基础信息里这两项描述性字段, 不影响年龄/所在地/阶段
    $info.on('click', '.hsim-reroll-base-btn', async (e) => {
      e.stopPropagation();
      const $btn = $(e.currentTarget);
      const name = $btn.data('name');
      if (!name) return;
      const oldText = $btn.text();
      $btn.prop('disabled', true).text('🎲 生成中...');
      await rerollFigure(String(name), [
        { key: 'appearance', label: '外表' },
        { key: 'occupation_status', label: '当前处境' },
      ]);
      const s = await getSettings();
      const data = await getData();
      showSidePanel(buildFloatBodyHtml(data, s), 'view');
    });

    // 模板版本切换(每个人物单独指定用哪个模板版本)
    $info.on('change', '.hsim-preset-select', async (e) => {
      e.stopPropagation();
      const name = $(e.currentTarget).data('name');
      const presetId = $(e.currentTarget).val();
      const data2 = await getData();
      if (!data2.figures[name]) return;
      data2.figures[name].templatePresetId = presetId;
      await saveData(data2);
      const s2 = await getSettings();
      const data3 = await getData();
      showSidePanel(buildFloatBodyHtml(data3, s2), 'view');
      toastr.info(`「${name}」已切换模板版本`);
    });

    // 点击人物名字/折叠箭头: 收起或展开这张卡片的详细内容(人物一多时方便只看想看的)。
    // 用 JS 先量出内容真实高度(scrollHeight), 让 max-height 从/到这个具体数值过渡,
    // 而不是用一个远大于实际内容的固定值——不然动画大部分时间"看起来没变化", 到最后
    // 突然收完/弹出, 显得很突兀。收起前先强制重排一次, 保证浏览器先应用"真实高度"这个
    // 起点, 再降到 0 才会触发平滑过渡, 而不是直接从 none/auto 跳过去。
    $info.on('click', '.hsim-away > summary', (e) => { awayOpen = !e.currentTarget.parentNode.open; });
    $info.on('click', '.hsim-fig-menu-btn', (e) => {
      e.stopPropagation();
      const name = $(e.currentTarget).data('name');
      if (name) openFigureActionsDialog(String(name));
    });
    $info.on('click', '.hsim-card-toggle, .hsim-card-name-toggle', (e) => {
      e.stopPropagation();
      const $card = $(e.currentTarget).closest('.hsim-card');
      const $body = $card.find('.hsim-card-body');
      const body = $body[0];
      if (!body) return;
      if ($card.hasClass('collapsed')) {
        // 展开: 过渡到测量出的真实高度, 动画结束后再放开限制(免得以后内容变长——比如重抽——被卡死)
        $card.removeClass('collapsed');
        const h = body.scrollHeight;
        $body.css('max-height', h + 'px');
        setTimeout(() => { if (!$card.hasClass('collapsed')) $body.css('max-height', ''); }, 320);
      } else {
        // 收起: 先钉死当前真实高度, 强制重排, 再降到 0, 才能从一个具体数值平滑过渡下去
        const h = body.scrollHeight;
        $body.css('max-height', h + 'px');
        void body.offsetHeight; // 强制重排
        $body.css('max-height', '0px');
        $card.addClass('collapsed');
      }
    });

    // 拖拽/点击判定: 用 Pointer Events (鼠标+触屏统一), 并用 setPointerCapture
    // 把后续 move/up 事件锁定在按钮自己身上, 不依赖 document 级别监听,
    // 这样比分开写 mouse*/touch* 更不容易在 webview 环境里失效。
    let drag = null; // { startX, startY, offX, offY, moved, pointerId }
    $main.on('pointerdown', (e) => {
      e.preventDefault();
      const rect = $island[0].getBoundingClientRect();
      drag = {
        startX: e.clientX, startY: e.clientY,
        offX: e.clientX - rect.left, offY: e.clientY - rect.top,
        moved: false, pointerId: e.pointerId,
      };
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch (err) {}
    });
    $main.on('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.pointerId) return;
      if (Math.abs(e.clientX - drag.startX) > 5 || Math.abs(e.clientY - drag.startY) > 5) drag.moved = true;
      if (drag.moved) {
        const w = $island.outerWidth() || 44;
        const h = $island.outerHeight() || 44;
        const margin = 4; // 留一点边距, 避免贴死在最边缘导致以后不好抓取
        const vwin = getVisibleWindow();
        let newLeft = e.clientX - drag.offX;
        let newTop = e.clientY - drag.offY;
        newLeft = Math.min(Math.max(newLeft, margin), vwin.innerWidth - w - margin);
        newTop = Math.min(Math.max(newTop, margin), vwin.innerHeight - h - margin);
        $island.css({ left: newLeft + 'px', top: newTop + 'px', right: 'auto' });
        if ($island.hasClass('expanded')) updateSatsDirection($island); // 拖拽途中如果已展开, 方向也跟着实时调整
        if ($info.hasClass('visible')) positionInfoPanel($island, $info);
      }
    });
    $main.on('pointerup pointercancel', (e) => {
      if (drag && !drag.moved) {
        if ($island.hasClass('expanded')) {
          $island.removeClass('expanded');
          collapseAll();
        } else {
          updateSatsDirection($island); // 展开前先判断主按钮离顶部够不够空间, 不够就改成向下弹出
          $island.addClass('expanded');
        }
      }
      drag = null;
    });

    // 卫星按钮
    $viewBtn.on('click', (e) => {
      e.stopPropagation();
      if ($info.hasClass('visible')) { $info.removeClass('visible'); $viewBtn.removeClass('active'); return; }
      showInfo();
    });
    $island.on('click', '[data-act="letters"]', (e) => { e.stopPropagation(); openLettersPanel(); });
    $island.on('click', '[data-act="articles"]', (e) => { e.stopPropagation(); openArticlesPanel(); });
    $island.on('click', '[data-act="review"]', (e) => { e.stopPropagation(); openReviewPanel(); });
    $island.on('click', '[data-act="personas"]', (e) => { e.stopPropagation(); openPersonaPanel(); });
    $island.on('click', '[data-act="template"]', (e) => { e.stopPropagation(); openTemplateSettings(); });
    $island.on('click', '[data-act="notyet"]', (e) => { e.stopPropagation(); openNotYetDialog(); });
    $island.on('click', '[data-act="run"]', (e) => { e.stopPropagation(); collapseAll(); runUpdate({ manual: true }); });
    $island.on('click', '[data-act="settings"]', (e) => { e.stopPropagation(); openSettings(); });

    // 点击胶囊/面板以外区域收起
    $(document).on('click.hsimIsland', (e) => {
      if ($island.is(e.target) || $island.has(e.target).length) return;
      if ($info.is(e.target) || $info.has(e.target).length) return;
      if (!e.target.isConnected) return; // 点的按钮已被新页面换掉, 不是点在外面
      if ($(e.target).closest('.popup, #toast-container').length) return;
      if ($info.hasClass('visible') && $info.find('[data-keep-open]').length) return; // 正在写信或改人物, 点外面不收起, 免得丢字
      collapseAll();
    });



    hsimIslandBuilt = true;
  } catch (e) {
    toastr.error('悬浮岛初始化失败: ' + e.message);
    console.error('[历史模拟器] ensureFloatPanel', e);
  }
}

/**
 * 根据主按钮当前离屏幕顶部还剩多少空间, 决定卫星按钮组是向上展开(默认)还是向下展开。
 * 9 个卫星按钮 + 间距大致需要 ~490px 竖直空间, 不够就切换成向下展开(加 sats-below 类)。
 */
export function updateSatsDirection($island) {
  const rect = $island[0].getBoundingClientRect();
  const neededHeight = 490;
  if (rect.top < neededHeight) {
    $island.addClass('sats-below');
  } else {
    $island.removeClass('sats-below');
  }
}

/**
 * 通用"侧滑面板"辅助函数: 所有需要弹窗的功能(查看状态/设置/时间线锁/
 * 自定义模板/清空确认)都共用同一个锚定在胶囊岛旁边的面板(.hsim-island-info)，
 * 而不是弹到屏幕中间的酒馆原生弹窗。
 */
export function showSidePanel(html, activeAct) {
  ensureFloatPanel();
  const $island = $('#hsim-island');
  const $info = $('.hsim-island-info');
  $info.html(html);
  positionInfoPanel($island, $info);
  $info.addClass('visible');
  updateSatsDirection($island);
  $island.addClass('expanded');
  $island.find('.hsim-island-sat').removeClass('active');
  if (activeAct) $island.find(`[data-act="${activeAct}"]`).addClass('active');
  return $info;
}

export function closeSidePanel() {
  $('.hsim-island-info').removeClass('visible');
  $('#hsim-island .hsim-island-sat').removeClass('active');
}

/**
 * 拿到"真正显示界面"所在的 window —— 不能直接用脚本自己的全局 window,
 * 酒馆助手脚本常跑在独立 iframe 里, 那个 window 的 innerWidth/innerHeight
 * 未必等于用户实际看到的视口尺寸(跟之前 applyTheme 踩的坑是同一类问题)。
 * $('body') 已确认能正确桥接到可见文档, 从它的 ownerDocument 反查 window 最可靠。
 */
export function getVisibleWindow() {
  try {
    const body = $('body')[0];
    const doc = body && body.ownerDocument;
    const win = doc && (doc.defaultView || doc.parentWindow);
    if (win && typeof win.innerWidth === 'number' && win.innerWidth > 0) return win;
  } catch (e) {}
  return window; // 兜底
}

export function positionInfoPanel($island, $info) {
  const rect = $island[0].getBoundingClientRect();
  const infoWidth = 340;
  let left = rect.left - infoWidth - 10;
  if (left < 8) left = rect.right + 10; // 左边放不下就放右边
  $info.css({ top: rect.top + 'px', left: left + 'px' });
}

export async function renderFloatPanel() {
  ensureFloatPanel();
  const $info = $('.hsim-island-info');
  // 只刷新"查看状态"页; 正在写信、改设置时不能把页面冲掉
  if ($info.hasClass('visible') && $('#hsim-island [data-act="view"]').hasClass('active')) {
    const data = await getData();
    const s = await getSettings();
    $info.html(buildFloatBodyHtml(data, s));
  }
}

/** 悬浮按钮拖丢了时放回右上角 */
export function resetIslandPosition() {
  ensureFloatPanel();
  $('#hsim-island').css({ left: '', top: '', right: '' });
  toastr.info('已放回右上角');
}

/** 有等你确认的身份变化时, 在按钮上点个黄圈 */
export function updatePersonaBadge(data) {
  const n = (data.knowPending || []).length;
  $('#hsim-island .hsim-island-main, #hsim-island [data-act="personas"]').css('outline', n ? '3px solid #fbbf24' : '');
}
