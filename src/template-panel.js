import { DEFAULT_FIELD_PROMPTS, TEMPLATE_CATEGORIES, TEMPLATE_FIELD_OPTIONS, defaultTemplate, getTemplatePresets, normalizeTemplateKeys } from './constants.js';
import { closeSidePanel, renderFloatPanel, showSidePanel } from './panel.js';
import { getSettings, saveSettings } from './storage.js';
import { escapeHtml } from './util.js';

export async function openTemplateSettings() {
  const s = await getSettings();
  const fieldPrompts = s.fieldPrompts || {};
  // 版本(预设)用本地可变副本跟踪增删改/切换编辑, 保存的时候才整体写回设置
  let presets = getTemplatePresets(s).map(p => ({ ...p, template: (p.template || []).map(t => ({ ...t })) }));
  let currentPresetId = 'default';
  // 自定义字段的"定义"(名称/图标/颜色/提示词)是全局共享的, 哪些字段在当前版本里被勾选才是每个版本各自的状态
  let localCustomFields = (Array.isArray(s.customFields) ? s.customFields : []).map(cf => ({ ...cf }));

  const getCurrentPreset = () => presets.find(p => p.id === currentPresetId) || presets[0];

  const categoryHtml = (cat, checkedKeys) => `
    <div style="font-weight:700; font-size:0.82em; opacity:0.75; margin:14px 0 6px; text-transform:uppercase; letter-spacing:0.05em;">${escapeHtml(cat.label)}</div>
    ${cat.fields.map(f => {
      const isCustomPrompt = !!(fieldPrompts[f.key] && fieldPrompts[f.key].trim());
      const promptValue = isCustomPrompt ? fieldPrompts[f.key] : (DEFAULT_FIELD_PROMPTS[f.key] || '');
      return `
      <div class="hsim-tpl-field-block" style="margin-bottom:2px;">
        <div style="display:flex; align-items:center; gap:10px; padding:8px 4px;">
          <label class="hsim-tpl-check-row" style="display:flex; align-items:center; gap:10px; cursor:pointer; flex:1; min-width:0;">
            <input type="checkbox" class="hsim-tpl-check hsim-check" data-key="${f.key}" ${checkedKeys.has(f.key) ? 'checked' : ''} style="flex-shrink:0;">
            <span>${f.icon} ${escapeHtml(f.label)}</span>
          </label>
          <span class="hsim-tpl-prompt-toggle" data-key="${f.key}" style="font-size:0.78em; opacity:0.65; cursor:pointer; text-decoration:underline dotted; flex-shrink:0; white-space:nowrap;">${isCustomPrompt ? '✏️ 已自定义' : '自定义提示词'}</span>
        </div>
        <div class="hsim-tpl-prompt-wrap" data-key="${f.key}" style="display:none; padding:0 4px 8px 32px;">
          <textarea class="hsim-input hsim-tpl-prompt" data-key="${f.key}" rows="3" style="width:100%; font-size:0.8em; padding:8px 12px; box-sizing:border-box; resize:vertical; line-height:1.5;">${escapeHtml(promptValue)}</textarea>
          <div style="font-size:0.72em; opacity:0.55; margin-top:2px;">这里显示的是当前生效的规则(默认规则或你之前的自定义, 所有版本共用)，直接改这段文字就是自定义；改回和默认一致会自动当作"没有自定义"处理。</div>
        </div>
      </div>`;
    }).join('')}`;

  const customRowHtml = (cf, customChecked) => `
    <div class="hsim-tpl-field-block" data-custom-key="${escapeHtml(cf.key)}" style="margin-bottom:2px;">
      <div style="display:flex; align-items:center; gap:10px; padding:8px 4px;">
        <label class="hsim-tpl-check-row" style="display:flex; align-items:center; gap:10px; cursor:pointer; flex:1; min-width:0;">
          <input type="checkbox" class="hsim-tpl-custom-check hsim-check" data-key="${escapeHtml(cf.key)}" ${customChecked.has(cf.key) ? 'checked' : ''} style="flex-shrink:0;">
          <span>${escapeHtml(cf.icon || '🔖')} ${escapeHtml(cf.label || cf.key)}</span>
        </label>
        <span class="hsim-tpl-custom-toggle" data-key="${escapeHtml(cf.key)}" style="font-size:0.78em; opacity:0.65; cursor:pointer; text-decoration:underline dotted; flex-shrink:0; white-space:nowrap;">编辑</span>
        <button type="button" class="hsim-btn-circle hsim-tpl-custom-del" data-key="${escapeHtml(cf.key)}" title="删除这个自定义字段(所有版本都会失去它)" style="width:22px; height:22px; flex-shrink:0; color:#ef4444;">✕</button>
      </div>
      <div class="hsim-tpl-custom-edit" data-key="${escapeHtml(cf.key)}" style="display:none; padding:0 4px 8px 32px;">
        <input type="text" class="hsim-input hsim-tpl-custom-label" data-key="${escapeHtml(cf.key)}" value="${escapeHtml(cf.label || '')}" placeholder="显示名称" style="width:100%; margin-bottom:6px; font-size:0.85em; padding:6px 12px;">
        <div style="display:flex; align-items:center; gap:8px; margin-bottom:2px;">
          <input type="text" class="hsim-input hsim-tpl-custom-icon" data-key="${escapeHtml(cf.key)}" value="${escapeHtml(cf.icon || '')}" placeholder="图标emoji" style="width:70px; font-size:0.85em; padding:6px 10px; text-align:center;">
          <input type="color" class="hsim-tpl-custom-color" data-key="${escapeHtml(cf.key)}" value="${cf.color || '#a855f7'}" title="这个颜色会用在卡片里这个字段的标题文字上" style="width:40px; height:32px; padding:0; border:none; border-radius:8px; cursor:pointer;">
          <span style="font-size:0.72em; opacity:0.55;">← 这个字段标题在卡片里显示的颜色</span>
        </div>
        <div style="height:6px;"></div>
        <textarea class="hsim-input hsim-tpl-custom-prompt" data-key="${escapeHtml(cf.key)}" rows="3" placeholder="告诉AI这个字段要提取什么内容(必填，没有内置默认规则)" style="width:100%; font-size:0.8em; padding:8px 12px; box-sizing:border-box; resize:vertical; line-height:1.5;">${escapeHtml(cf.prompt || '')}</textarea>
      </div>
    </div>`;

  const renderCustomList = (customChecked) => localCustomFields.map(cf => customRowHtml(cf, customChecked)).join('') || '<div style="opacity:0.5; font-size:0.82em; padding:4px;">还没有自定义字段</div>';

  const presetOptionsHtml = () => presets.map(p => `<option value="${escapeHtml(p.id)}" ${p.id === currentPresetId ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('');

  // 渲染"当前正在编辑的版本"对应的勾选列表(分组字段 + 自定义字段), 整段替换 #hsim-tpl-body
  const renderBody = () => {
    const preset = getCurrentPreset();
    const checkedKeys = new Set(normalizeTemplateKeys(preset.template));
    const customChecked = new Set(localCustomFields.filter(cf => checkedKeys.has(cf.key)).map(cf => cf.key));
    return `
      ${TEMPLATE_CATEGORIES.map(cat => categoryHtml(cat, checkedKeys)).join('')}
      <div style="font-weight:700; font-size:0.82em; opacity:0.75; margin:14px 0 6px; text-transform:uppercase; letter-spacing:0.05em;">自定义</div>
      <div id="hsim-tpl-custom-list">${renderCustomList(customChecked)}</div>
      <button type="button" id="hsim-tpl-custom-add" class="hsim-btn" style="background:rgba(var(--hsim-accent-rgb),0.15); color:var(--hsim-panel-text); box-shadow:none; margin-top:6px;">+ 添加自定义字段</button>
    `;
  };

  // 把 DOM 里当前勾选的状态收集回 presets 数组里对应版本的 template(切换版本/保存前都要调用一次, 不然会丢失刚才的修改)
  // 只存 key 字符串, 不存图标/颜色/标签——这些每次显示时现查, 改了默认颜色/自定义字段的名字不用回来重新勾一遍。
  const collectCurrentChecksIntoPreset = () => {
    const checked = [];
    $info.find('.hsim-tpl-check:checked').each(function () { checked.push($(this).data('key')); });
    const customCheckedKeys = [];
    $info.find('.hsim-tpl-custom-check:checked').each(function () { customCheckedKeys.push($(this).data('key')); });
    const orderedKeys = TEMPLATE_FIELD_OPTIONS.map(f => f.key).filter(k => checked.includes(k));
    const newTemplate = [...orderedKeys, ...customCheckedKeys.filter(k => localCustomFields.some(cf => cf.key === k))];
    const preset = getCurrentPreset();
    if (preset) preset.template = newTemplate;
  };
  // 把当前编辑区里自定义字段的最新内容(名称/图标/颜色/提示词)同步回 localCustomFields(全局共享, 不分版本)
  const collectCustomFieldEdits = () => {
    $info.find('.hsim-tpl-custom-label').each(function () {
      const key = $(this).data('key');
      const cf = localCustomFields.find(c => c.key === key);
      if (cf) cf.label = String($(this).val() || '').trim() || cf.key;
    });
    $info.find('.hsim-tpl-custom-icon').each(function () {
      const key = $(this).data('key');
      const cf = localCustomFields.find(c => c.key === key);
      if (cf) cf.icon = String($(this).val() || '').trim() || '🔖';
    });
    $info.find('.hsim-tpl-custom-color').each(function () {
      const key = $(this).data('key');
      const cf = localCustomFields.find(c => c.key === key);
      if (cf) cf.color = $(this).val() || '#a855f7';
    });
    $info.find('.hsim-tpl-custom-prompt').each(function () {
      const key = $(this).data('key');
      const cf = localCustomFields.find(c => c.key === key);
      if (cf) cf.prompt = String($(this).val() || '').trim();
    });
  };

  const html = `
    <div class="hsim-panel hsim-scroll" style="max-height:60vh;">
      <h3>状态模板</h3>
      <details class="hsim-intro-details" style="margin-bottom:8px;">
        <summary>ℹ️ 说明 <span class="hsim-intro-toggle-text hsim-intro-toggle-open">(点击收起)</span><span class="hsim-intro-toggle-text hsim-intro-toggle-closed">(点击展开)</span></summary>
        <div style="font-size:0.85em; opacity:0.8; line-height:1.6; padding-top:6px;">
          勾选"查看状态"卡片里要显示哪些字段。与"一键重抽"共用同一份字段列表——重抽只会重新生成勾选了的字段。
          显示顺序固定按下面分组的先后顺序(自定义字段排在最后)，不支持拖动调整。点每个字段右边的"自定义提示词"
          可以展开、直接编辑这个字段当前实际在用的提取规则(默认规则或你之前的修改，所有版本共用同一份规则)。
          可以建多个版本，在"查看状态"卡片里给每个人物单独指定用哪个版本。
        </div>
      </details>
      <div style="display:flex; align-items:center; gap:6px; margin-bottom:14px; flex-wrap:wrap;">
        <select id="hsim-tpl-preset-select" class="hsim-input" style="flex:1; min-width:100px; padding:6px 10px;">${presetOptionsHtml()}</select>
        <button type="button" id="hsim-tpl-preset-add" class="hsim-btn-circle" title="新建一个版本" style="width:32px; height:32px;">➕</button>
        <button type="button" id="hsim-tpl-preset-rename" class="hsim-btn-circle" title="重命名当前版本" style="width:32px; height:32px;">✏️</button>
        <button type="button" id="hsim-tpl-preset-del" class="hsim-btn-circle" title="删除当前版本(默认版本不能删)" style="width:32px; height:32px; color:#ef4444;">🗑️</button>
        <button type="button" id="hsim-tpl-reset" class="hsim-btn-circle" title="恢复默认模板(把当前版本的勾选清空重置)" style="width:32px; height:32px;">🔄</button>
      </div>
      <div id="hsim-tpl-body">${renderBody()}</div>
      <div style="display:flex; gap:8px; margin-top:14px;">
        <button type="button" id="hsim-tpl-save" class="hsim-btn" style="flex:1; margin-top:0;">💾 保存</button>
        <button type="button" id="hsim-tpl-close" class="hsim-btn" style="flex:1; margin-top:0; background:rgba(0,0,0,0); border:1px solid rgba(var(--hsim-accent-rgb),0.3); color:var(--hsim-panel-text); box-shadow:none;">✕ 关闭</button>
      </div>
    </div>`;

  const $info = showSidePanel(html, 'template');
  $info.off('.hsimTpl');

  $info.on('click.hsimTpl', '.hsim-tpl-prompt-toggle', (e) => {
    const key = $(e.currentTarget).data('key');
    $info.find(`.hsim-tpl-prompt-wrap[data-key="${CSS.escape(String(key))}"]`).slideToggle(150);
  });
  $info.on('click.hsimTpl', '.hsim-tpl-custom-toggle', (e) => {
    const key = $(e.currentTarget).data('key');
    $info.find(`.hsim-tpl-custom-edit[data-key="${CSS.escape(String(key))}"]`).slideToggle(150);
  });
  $info.on('click.hsimTpl', '.hsim-tpl-custom-del', (e) => {
    collectCurrentChecksIntoPreset();
    collectCustomFieldEdits();
    const key = $(e.currentTarget).data('key');
    localCustomFields = localCustomFields.filter(cf => cf.key !== key);
    // 每个版本的勾选列表里也要把这个字段摘掉, 不然会残留一个查不到定义的 key
    presets.forEach(p => { p.template = normalizeTemplateKeys(p.template).filter(k => k !== key); });
    $info.find('#hsim-tpl-body').html(renderBody());
  });
  $info.on('click.hsimTpl', '#hsim-tpl-custom-add', () => {
    collectCurrentChecksIntoPreset();
    collectCustomFieldEdits();
    const n = localCustomFields.length + 1;
    const key = `custom_${Date.now().toString(36)}${Math.floor(Math.random() * 36).toString(36)}`;
    localCustomFields.push({ key, label: `自定义${n}`, icon: '🔖', color: '#a855f7', prompt: '' });
    $info.find('#hsim-tpl-body').html(renderBody());
    $info.find(`.hsim-tpl-custom-edit[data-key="${CSS.escape(key)}"]`).show();
  });
  $info.on('click.hsimTpl', '#hsim-tpl-reset', () => {
    const preset = getCurrentPreset();
    if (preset) preset.template = defaultTemplate();
    $info.find('#hsim-tpl-body').html(renderBody());
    // 恢复默认只重置当前版本的勾选状态, 自定义提示词/自定义字段本身是你自己写的内容, 不跟着清空
  });

  // 切换版本: 先把当前勾选状态和自定义字段编辑内容收进 presets/localCustomFields, 再切到新版本重新渲染
  $info.on('change.hsimTpl', '#hsim-tpl-preset-select', (e) => {
    collectCurrentChecksIntoPreset();
    collectCustomFieldEdits();
    currentPresetId = $(e.currentTarget).val();
    $info.find('#hsim-tpl-body').html(renderBody());
  });
  $info.on('click.hsimTpl', '#hsim-tpl-preset-add', () => {
    collectCurrentChecksIntoPreset();
    collectCustomFieldEdits();
    const id = `preset_${Date.now().toString(36)}${Math.floor(Math.random() * 36).toString(36)}`;
    const n = presets.length; // 默认版本占1个, 新版本从"版本2"开始比较符合直觉
    presets.push({ id, name: `版本${n + 1}`, template: defaultTemplate() });
    currentPresetId = id;
    $info.find('#hsim-tpl-preset-select').html(presetOptionsHtml());
    $info.find('#hsim-tpl-body').html(renderBody());
    toastr.info('已新建版本, 记得改个名字、勾选字段后点保存');
  });
  $info.on('click.hsimTpl', '#hsim-tpl-preset-rename', () => {
    const preset = getCurrentPreset();
    if (!preset) return;
    const $wrap = $(`
      <div style="padding:10px 4px;">
        <input type="text" id="hsim-tpl-rename-input" class="hsim-input" value="${escapeHtml(preset.name)}" style="width:100%; margin-bottom:8px;">
        <div style="display:flex; gap:8px;">
          <button type="button" id="hsim-tpl-rename-ok" class="hsim-btn" style="flex:1; margin-top:0;">确定</button>
          <button type="button" id="hsim-tpl-rename-cancel" class="hsim-btn" style="flex:1; margin-top:0; background:rgba(0,0,0,0); border:1px solid rgba(var(--hsim-accent-rgb),0.3); color:var(--hsim-panel-text); box-shadow:none;">取消</button>
        </div>
      </div>`);
    $info.find('#hsim-tpl-preset-select').closest('div').after($wrap);
    $wrap.find('#hsim-tpl-rename-ok').on('click', () => {
      const val = String($wrap.find('#hsim-tpl-rename-input').val() || '').trim();
      if (val) preset.name = val;
      $info.find('#hsim-tpl-preset-select').html(presetOptionsHtml());
      $wrap.remove();
    });
    $wrap.find('#hsim-tpl-rename-cancel').on('click', () => $wrap.remove());
  });
  $info.on('click.hsimTpl', '#hsim-tpl-preset-del', () => {
    if (currentPresetId === 'default') { toastr.warning('默认版本不能删除'); return; }
    presets = presets.filter(p => p.id !== currentPresetId);
    currentPresetId = 'default';
    $info.find('#hsim-tpl-preset-select').html(presetOptionsHtml());
    $info.find('#hsim-tpl-body').html(renderBody());
    toastr.info('已删除该版本, 记得点保存才会真正生效(用过这个版本的人物会自动改用默认版本)');
  });

  $info.on('click.hsimTpl', '#hsim-tpl-save', async () => {
    collectCurrentChecksIntoPreset();
    collectCustomFieldEdits();

    const emptyPromptField = localCustomFields.find(cf => !cf.prompt);
    if (emptyPromptField) {
      toastr.warning(`自定义字段「${emptyPromptField.label}」还没填提取要求, 请补全或删除后再保存`);
      return;
    }
    const newFieldPrompts = {};
    $info.find('.hsim-tpl-prompt').each(function () {
      const key = $(this).data('key');
      const val = String($(this).val() || '').trim();
      const def = (DEFAULT_FIELD_PROMPTS[key] || '').trim();
      // 跟默认规则完全一致就不算自定义, 不存进去——这样以后我更新默认规则文案,
      // 没动过这个框的人会自动跟着用新默认, 而不是被这次"预填"悄悄锁死在旧文案上。
      if (val && val !== def) newFieldPrompts[key] = val;
    });

    // 兼容旧结构: displayTemplate 继续存一份"默认版本"的内容, 万一哪里还在直接读它
    const defaultPreset = presets.find(p => p.id === 'default');
    await saveSettings({
      templatePresets: presets,
      displayTemplate: defaultPreset ? defaultPreset.template : defaultTemplate(),
      fieldPrompts: newFieldPrompts,
      customFields: localCustomFields,
    });
    toastr.success(`已保存 (${presets.length} 个版本)`);
    await renderFloatPanel();
    closeSidePanel();
  });
  $info.on('click.hsimTpl', '#hsim-tpl-close', () => closeSidePanel());
}
