import { chatComplete } from './api.js';
import { buildStatePrompt, mergeFigures, rollbackFrom } from './figures.js';
import { refreshInjection } from './inject.js';
import { parseStateJson } from './json.js';
import { closeSidePanel, renderFloatPanel, updatePersonaBadge } from './panel.js';
import { collectProposals, dropPersonaFigures, getPersonas } from './personas.js';
import { keepPresent } from './scene.js';
import { getData, getSettings, saveData } from './storage.js';
import { getChatKey, getNewFloors } from './tavern.js';
import { applyFloorTime, followStoryTime, normalizeDateText, parseDateRange } from './time.js';
import { autoFillTimelines, checkTimelineFirewall } from './timeline.js';

export let busy = false;

export async function runUpdate({ manual = false } = {}) {
  if (busy) { if (manual) toastr.info('正在更新, 请稍候'); return; }
  const s = await getSettings();
  if (!s.enabled && !manual) return;
  const data = await getData();
  let windowFloors = await getNewFloors(data);

  if (!windowFloors.length) {
    if (manual) {
      await followStoryTime({ forceSync: true });
      toastr.info('没有新楼层需要处理, 已重新核对时间');
      await autoFillTimelines();
    }
    return;
  }
  if (windowFloors.length > s.maxWindowFloors) windowFloors = windowFloors.slice(-s.maxWindowFloors);

  busy = true;
  if (manual) toastr.info(`开始更新创作状态 (${windowFloors.length} 个新楼层)...`);
  const chatKey = getChatKey();
  let done = false;
  try {
    let figureCount = 0;

    await applyFloorTime(data, s);
    const msgs = buildStatePrompt(windowFloors, data, s, await getPersonas());
    const res = await chatComplete(msgs);
    const parsed = parseStateJson(res);
    if (getChatKey() !== chatKey) { toastr.info('已切换聊天, 这次的更新结果作废'); return; }
    // 等 AI 返回期间你可能手动改过人物, 或自动补过时间线: 以现在存着的为准再合并
    let merged = await getData();
    const prevDate = merged.currentDate || '';
    const topFloor = windowFloors[windowFloors.length - 1].message_id;

    const run = { top: topFloor, prevLast: merged.lastFloor ?? -1, prevDate };
    await applyFloorTime(merged, s);
    // 楼层里有时间标记时完全以标记为准, AI 的判断只在没有任何标记时兜底
    const marked = s.followFloorTime && (merged.dateSource === 'bbs' || merged.dateSource === 'header');
    if (parsed.current_date && !marked) {
      const known = parseDateRange(merged.currentDate);
      const nd = normalizeDateText(parsed.current_date, known ? known.min.slice(0, 4) : '');
      if (nd) { merged.currentDate = nd; merged.currentTime = ''; merged.dateSource = 'ai'; merged.dateFloor = topFloor; }
      else console.warn('[历史模拟器] 认不出的日期, 已忽略:', parsed.current_date);
    }
    run.date = merged.currentDate || '';
    merged.runs = [...(Array.isArray(merged.runs) ? merged.runs : []), run].slice(-30);
    const personas = await getPersonas();
    parsed.figures = keepPresent(dropPersonaFigures(parsed.figures, personas), windowFloors);
    const asked = collectProposals(merged, parsed.know_changes, personas, windowFloors);
    if (parsed.figures.length) {
      merged = mergeFigures(merged, parsed.figures, windowFloors, s);
      figureCount = parsed.figures.length;
    } else {
      merged.lastFloor = Math.max(merged.lastFloor ?? -1, topFloor);
    }

    await saveData(merged);
    await refreshInjection(merged);

    toastr.success(figureCount ? `已更新: ${figureCount} 位在场人物的状态` : '在场的人没有新的创作状态, 进度已推进');
    if (asked) toastr.info(`有 ${asked} 条身份变化等你确认，点 🎭 查看`, '马甲', { timeOut: 10000 });
    updatePersonaBadge(merged);
    await renderFloatPanel();

    checkTimelineFirewall(merged);
    done = true;
  } catch (e) {
    toastr.error('更新失败: ' + e.message);
    console.error('[历史模拟器]', e);
  } finally {
    busy = false;
  }
  if (done) await autoFillTimelines();
}

export async function onMessageReceived() {
  const s = await getSettings();
  await followStoryTime();
  if (!s.enabled) return;
  const data = await getData();
  const newCount = (await getNewFloors(data)).length;
  if (newCount >= s.interval) await runUpdate({ manual: false });
  else await autoFillTimelines();
}

export async function onMessageDeletedOrSwiped(messageId) {
  const id = typeof messageId === 'number' ? messageId : parseInt(messageId, 10);
  if (!Number.isNaN(id)) await rollbackFrom(id);
  await followStoryTime();
  updatePersonaBadge(await getData());
}

export async function onChatChanged() {
  if (!$('#hsim-island [data-act="view"]').hasClass('active')) closeSidePanel(); // 别的聊天的编辑页不能留着
  try { await followStoryTime({ forceSync: true }); updatePersonaBadge(await getData()); } catch (e) { console.warn('[历史模拟器] 切换聊天后刷新失败', e); }
}
