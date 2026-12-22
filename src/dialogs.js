import { BASE_FIELD_KEYS, STAGES, STAGE_LABEL, TEMPLATE_FIELD_OPTIONS, findFieldMeta } from './constants.js';
import { keepManualValues } from './figures.js';
import { refreshInjection } from './inject.js';
import { closeSidePanel, renderFloatPanel, showSidePanel } from './panel.js';
import { emptyData, getData, getSettings, saveData } from './storage.js';
import { dedupeTimelineItems } from './time.js';
import { escapeHtml } from './util.js';

export async function openFigureActionsDialog(name) {
  const html = `
    <div class="hsim-panel">
      <h3>人物操作</h3>
      <div style="font-size:0.9em; opacity:0.8; margin-bottom:14px;">「${escapeHtml(name)}」</div>
      <button type="button" id="hsim_fig_edit" class="hsim-btn" style="margin-top:0; background:rgba(var(--hsim-accent-rgb),0.15); color:var(--hsim-panel-text); box-shadow:none;">✏️ 编辑字段</button>
      <button type="button" id="hsim_fig_merge" class="hsim-btn" style="margin-top:8px; background:rgba(var(--hsim-accent-rgb),0.15); color:var(--hsim-panel-text); box-shadow:none;">🔗 合并到其他人物</button>
      <button type="button" id="hsim_fig_delete" class="hsim-btn" style="margin-top:8px; background:linear-gradient(135deg,#ef4444,#b91c1c);">🗑️ 删除此人物</button>
      <button type="button" id="hsim_fig_close" class="hsim-btn" style="margin-top:14px; background:rgba(0,0,0,0); border:1px solid rgba(var(--hsim-accent-rgb),0.3); color:var(--hsim-panel-text); box-shadow:none;">✕ 关闭</button>
    </div>`;
  const $info = showSidePanel(html, null);
  $info.off('.hsimFigActions');
  $info.on('click.hsimFigActions', '#hsim_fig_edit', () => openEditFigureDialog(name));
  $info.on('click.hsimFigActions', '#hsim_fig_merge', () => openMergeFigureDialog(name));
  $info.on('click.hsimFigActions', '#hsim_fig_delete', () => openDeleteFigureConfirm(name));
  $info.on('click.hsimFigActions', '#hsim_fig_close', () => closeSidePanel());
}

export async function openDeleteFigureConfirm(name) {
  const html = `
    <div class="hsim-panel">
      <h3>删除人物</h3>
      <div style="font-size:0.9em; line-height:1.6; margin-bottom:16px; color:#f87171;">
        ⚠️ 确定删除「${escapeHtml(name)}」的所有记录(现况/历史时间线/别名)? 此操作不可撤销。
      </div>
      <div style="display:flex; gap:8px;">
        <button type="button" id="hsim_fig_del_confirm" class="hsim-btn" style="flex:1; margin-top:0; background:linear-gradient(135deg,#ef4444,#b91c1c);">🗑️ 确认删除</button>
        <button type="button" id="hsim_fig_del_cancel" class="hsim-btn" style="flex:1; margin-top:0; background:rgba(0,0,0,0); border:1px solid rgba(var(--hsim-accent-rgb),0.3); color:var(--hsim-panel-text); box-shadow:none;">取消</button>
      </div>
    </div>`;
  const $info = showSidePanel(html, null);
  $info.off('.hsimFigDel');
  $info.on('click.hsimFigDel', '#hsim_fig_del_cancel', () => closeSidePanel());
  $info.on('click.hsimFigDel', '#hsim_fig_del_confirm', async () => {
    const data = await getData();
    delete data.figures[name];
    delete data.aliases[name];
    await saveData(data);
    await refreshInjection(data);
    toastr.success(`已删除「${name}」`);
    await renderFloatPanel();
    closeSidePanel();
  });
}

export async function openMergeFigureDialog(name) {
  const data = await getData();
  const others = Object.keys(data.figures).filter(n => n !== name);
  if (!others.length) { toastr.info('没有其它人物可以合并'); return; }
  const html = `
    <div class="hsim-panel hsim-scroll" style="max-height:60vh;">
      <h3>合并人物</h3>
      <div style="font-size:0.85em; opacity:0.8; margin-bottom:12px; line-height:1.6;">
        把「${escapeHtml(name)}」并入下面选的目标人物: 「${escapeHtml(name)}」会变成目标的一个别名; 目标已有的字段优先保留,
        目标缺的字段用「${escapeHtml(name)}」的补上; 历史时间线(已发生/尚未发生)和最近变化会合并去重。
        合并完成后「${escapeHtml(name)}」这条独立记录会被删除, 这一步不可撤销。
      </div>
      <select id="hsim_merge_target" class="hsim-input" style="width:100%; margin-bottom:14px;">
        ${others.map(n => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('')}
      </select>
      <div style="display:flex; gap:8px;">
        <button type="button" id="hsim_merge_confirm" class="hsim-btn" style="flex:1; margin-top:0;">🔗 确认合并</button>
        <button type="button" id="hsim_merge_cancel" class="hsim-btn" style="flex:1; margin-top:0; background:rgba(0,0,0,0); border:1px solid rgba(var(--hsim-accent-rgb),0.3); color:var(--hsim-panel-text); box-shadow:none;">取消</button>
      </div>
    </div>`;
  const $info = showSidePanel(html, null);
  $info.off('.hsimMerge');
  $info.on('click.hsimMerge', '#hsim_merge_cancel', () => closeSidePanel());
  $info.on('click.hsimMerge', '#hsim_merge_confirm', async () => {
    const target = String($info.find('#hsim_merge_target').val() || '');
    if (!target) return;
    const data2 = await getData();
    const src = data2.figures[name];
    const tgt = data2.figures[target];
    if (!src || !tgt) { toastr.error('数据异常, 合并失败'); return; }

    data2.aliases[target] = Array.from(new Set([...(data2.aliases[target] || []), name, ...(data2.aliases[name] || [])]));
    delete data2.aliases[name];

    const scalarKeys = ['type', 'age', 'appearance', 'location', 'occupation_status', 'job', 'rank', 'stage',
      'considering', 'struggle', 'aesthetic_stance', 'habits', 'recent_completion', 'next_plan', 'public_status',
      'social', 'templatePresetId', 'not_yet_locked', 'not_yet_reliable', 'not_yet_note', 'not_yet_as_of'];
    for (const k of scalarKeys) {
      if ((tgt[k] === undefined || tgt[k] === '' || tgt[k] == null) && src[k] !== undefined && src[k] !== '') tgt[k] = src[k];
    }
    // 自定义字段(动态key, 不在上面固定列表里)也顺带补一下
    const handledKeys = new Set([...scalarKeys, 'past', 'not_yet', 'timeline', 'updated_at_floor', 'history', 'history_truncated', 'manual', 'auto_tl']);
    for (const k of Object.keys(src)) {
      if (handledKeys.has(k)) continue;
      if ((tgt[k] === undefined || tgt[k] === '' || tgt[k] == null) && src[k] !== undefined && src[k] !== '') tgt[k] = src[k];
    }
    const byDate = (a, b) => (a.date || '').localeCompare(b.date || '');
    tgt.past = dedupeTimelineItems([...(tgt.past || []), ...(src.past || [])]).sort(byDate);
    tgt.not_yet = dedupeTimelineItems([...(tgt.not_yet || []), ...(src.not_yet || [])]).sort(byDate);
    tgt.timeline = [...(tgt.timeline || []), ...(src.timeline || [])].slice(-10);

    delete data2.figures[name];
    await saveData(data2);
    await refreshInjection(data2);
    toastr.success(`已把「${name}」合并到「${target}」`);
    await renderFloatPanel();
    closeSidePanel();
  });
}

export async function openEditFigureDialog(name) {
  const data = await getData();
  const f = data.figures[name];
  if (!f) { toastr.warning('找不到该人物'); return; }
  const s = await getSettings();
  const customFields = Array.isArray(s.customFields) ? s.customFields : [];

  // 汇总所有可编辑字段(基础字段 + 全部内置字段 + 全部自定义字段), 不受当前模板勾选限制——
  // 手动编辑是"给这个人物补数据", 跟"现在显示哪些字段"是两件事。
  const seen = new Set();
  const editableFields = [];
  for (const k of BASE_FIELD_KEYS) {
    if (seen.has(k)) continue; seen.add(k);
    const meta = findFieldMeta(k, customFields);
    editableFields.push({ key: k, label: (meta && meta.label) || k });
  }
  for (const opt of TEMPLATE_FIELD_OPTIONS) {
    if (seen.has(opt.key)) continue; seen.add(opt.key);
    editableFields.push({ key: opt.key, label: opt.label });
  }
  for (const cf of customFields) {
    if (seen.has(cf.key)) continue; seen.add(cf.key);
    editableFields.push({ key: cf.key, label: cf.label || cf.key });
  }

  const rowsHtml = editableFields.map(ef => `
    <div style="margin-bottom:10px;">
      <label style="display:block; font-size:0.82em; opacity:0.75; margin-bottom:3px;">${escapeHtml(ef.label)}</label>
      <textarea class="hsim-input hsim-edit-field" data-key="${escapeHtml(ef.key)}" rows="1" style="width:100%; font-size:0.85em; padding:6px 12px; box-sizing:border-box; resize:vertical;">${escapeHtml(f[ef.key] || '')}</textarea>
    </div>`).join('');
  const stageOptionsHtml = STAGES.map(st => `<option value="${st}" ${f.stage === st ? 'selected' : ''}>${escapeHtml(STAGE_LABEL[st] || st)}</option>`).join('');

  const html = `
    <div class="hsim-panel hsim-scroll" data-keep-open style="max-height:60vh;">
      <h3>编辑人物</h3>
      <div style="font-size:0.85em; opacity:0.8; margin-bottom:6px;">「${escapeHtml(name)}」</div>
      <div style="font-size:0.78em; opacity:0.65; margin-bottom:12px;">直接改文字就是手动修改, 不受当前模板勾选限制; 留空表示清空这个字段。</div>
      <div style="margin-bottom:10px;">
        <label style="display:block; font-size:0.82em; opacity:0.75; margin-bottom:3px;">当前创作阶段</label>
        <select id="hsim_edit_stage" class="hsim-input" style="width:100%;">${stageOptionsHtml}</select>
      </div>
      ${rowsHtml}
      <div style="display:flex; gap:8px; margin-top:14px;">
        <button type="button" id="hsim_edit_save" class="hsim-btn" style="flex:1; margin-top:0;">💾 保存</button>
        <button type="button" id="hsim_edit_close" class="hsim-btn" style="flex:1; margin-top:0; background:rgba(0,0,0,0); border:1px solid rgba(var(--hsim-accent-rgb),0.3); color:var(--hsim-panel-text); box-shadow:none;">✕ 关闭</button>
      </div>
    </div>`;

  const $info = showSidePanel(html, null);
  $info.off('.hsimEdit');
  $info.on('click.hsimEdit', '#hsim_edit_close', () => closeSidePanel());
  $info.on('click.hsimEdit', '#hsim_edit_save', async () => {
    const data2 = await getData();
    const f2 = data2.figures[name];
    if (!f2) { toastr.error('该人物记录已不存在'); return; }
    const edited = {};
    const setField = (key, val) => { if ((f2[key] || '') !== val) { f2[key] = val; edited[key] = val; } };
    setField('stage', $info.find('#hsim_edit_stage').val());
    $info.find('.hsim-edit-field').each(function () {
      setField($(this).data('key'), String($(this).val() || '').trim());
    });
    if (Object.keys(edited).length) keepManualValues(f2, edited);
    await saveData(data2);
    await refreshInjection(data2);
    toastr.success(`「${name}」已保存修改`);
    await renderFloatPanel();
    closeSidePanel();
  });
}

export async function clearStates() {
  const html = `
    <div class="hsim-panel">
      <h3>清空记录</h3>
      <div style="font-size:0.9em; line-height:1.6; margin-bottom:16px; color:#f87171;">
        ⚠️ 确定清空本局所有创作状态记录(人物现况/历史时间线)? 此操作不可撤销。
      </div>
      <div style="display:flex; gap:8px;">
        <button type="button" id="hsim_clear_confirm" class="hsim-btn" style="flex:1; margin-top:0; background:linear-gradient(135deg,#ef4444,#b91c1c);">🗑️ 确认清空</button>
        <button type="button" id="hsim_clear_cancel" class="hsim-btn" style="flex:1; margin-top:0; background:rgba(0,0,0,0); border:1px solid rgba(var(--hsim-accent-rgb),0.3); color:var(--hsim-panel-text); box-shadow:none;">取消</button>
      </div>
    </div>`;
  const $info = showSidePanel(html, 'clear');
  $info.off('.hsimClear');
  $info.on('click.hsimClear', '#hsim_clear_cancel', () => closeSidePanel());
  $info.on('click.hsimClear', '#hsim_clear_confirm', async () => {
    await saveData(emptyData());
    await refreshInjection(emptyData());
    toastr.success('🗑️ 已清空本局创作状态记录');
    await renderFloatPanel();
    closeSidePanel();
  });
}
