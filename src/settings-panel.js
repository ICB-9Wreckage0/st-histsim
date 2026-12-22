import { cleanKey, fetchModels } from './api.js';
import { DEFAULT_SETTINGS, getTemplatePresets } from './constants.js';
import { clearStates } from './dialogs.js';
import { closeSidePanel, renderFloatPanel, showSidePanel } from './panel.js';
import { getSettings, saveSettings } from './storage.js';
import { applyTheme, getEffectiveAccent } from './theme.js';

/**
 * 不问存储"应该是什么", 问页面"现在实际是什么"——直接读当前生效的 CSS 变量。
 * CSS 自定义属性不会被浏览器归一化/重新格式化, 读回来的就是 applyTheme 当初原样写进去的
 * 那个十六进制字符串, 可以直接喂给 <input type="color">。用这个当"信任源", 不管底层存储
 * 读写之间出没出现过什么时序问题, 设置面板打开时显示的都是你现在真正看到的那个状态。
 */
export function readLiveTheme() {
  try {
    const bodyEl = $('body')[0];
    if (!bodyEl) return null;
    const theme = $('body').hasClass('hsim-theme-light') ? 'light' : 'dark';
    const accent = (getComputedStyle(bodyEl).getPropertyValue('--hsim-accent') || '').trim();
    if (!/^#[0-9a-fA-F]{6}$/.test(accent)) return null;
    return { theme, accent };
  } catch (e) { return null; }
}

export async function openSettings() {
  const s = await getSettings();
  const live = readLiveTheme();
  const initialTheme = live ? live.theme : (s.theme === 'light' ? 'light' : 'dark');
  const initialAccent = live ? live.accent : getEffectiveAccent({ ...s, theme: initialTheme });
  const html = `
    <div class="hsim-panel hsim-scroll" style="max-height:60vh;">
      <h3>历史模拟器 · 设置</h3>
      <div class="hsim-row">
        <label for="hsim_enabled">总开关(启用自动更新)</label>
        <label class="hsim-switch"><input type="checkbox" id="hsim_enabled" ${s.enabled ? 'checked' : ''}><span class="hsim-slider"></span></label>
      </div>
      <div class="hsim-row">
        <label for="hsim_interval">触发间隔(每 N 个 AI 楼层)</label>
        <input type="text" inputmode="numeric" pattern="[0-9]*" id="hsim_interval" class="hsim-input hsim-input-num" value="${s.interval}">
      </div>
      <div class="hsim-row">
        <label for="hsim_follow">故事时间自动跟随楼层</label>
        <label class="hsim-switch"><input type="checkbox" id="hsim_follow" ${s.followFloorTime ? 'checked' : ''}><span class="hsim-slider"></span></label>
      </div>
      <div class="hsim-row">
        <label for="hsim_autotl">自动补历史时间线(每个新人物约 1 次请求)</label>
        <label class="hsim-switch"><input type="checkbox" id="hsim_autotl" ${s.autoTimeline ? 'checked' : ''}><span class="hsim-slider"></span></label>
      </div>
      <div class="hsim-row">
        <label for="hsim_maxinject">每次最多交给 AI 几个人物</label>
        <input type="text" inputmode="numeric" pattern="[0-9]*" id="hsim_maxinject" class="hsim-input hsim-input-num" value="${s.maxInject}">
      </div>
      <div class="hsim-row">
        <label for="hsim_window">剧情窗口上限(单次回看最多楼数)</label>
        <input type="text" inputmode="numeric" pattern="[0-9]*" id="hsim_window" class="hsim-input hsim-input-num" value="${s.maxWindowFloors}">
      </div>
      <div class="hsim-row">
        <label for="hsim_tl">时间线保留条数</label>
        <input type="text" inputmode="numeric" pattern="[0-9]*" id="hsim_tl" class="hsim-input hsim-input-num" value="${s.maxTimelineLen}">
      </div>
      <hr class="hsim-divider">
      <div class="hsim-row">
        <label for="hsim_source">接口来源</label>
        <select id="hsim_source" class="hsim-select" style="width:140px;">
          <option value="tavern" ${s.source === 'tavern' ? 'selected' : ''}>跟随酒馆连接</option>
          <option value="openai" ${s.source === 'openai' ? 'selected' : ''}>OpenAI 兼容(DeepSeek 等)</option>
          <option value="claude" ${s.source === 'claude' ? 'selected' : ''}>Claude</option>
          <option value="gemini" ${s.source === 'gemini' ? 'selected' : ''}>Gemini</option>
        </select>
      </div>
      <div id="hsim_custom" style="display:none;">
        <div class="hsim-row"><label for="hsim_url">Endpoint</label><input type="text" id="hsim_url" class="hsim-input" style="width:60%;" placeholder="https://api..."></div>
        <div class="hsim-row"><label for="hsim_key">API Key</label><input type="password" id="hsim_key" autocomplete="new-password" class="hsim-input" style="width:60%;" placeholder="sk-..."></div>
        <div class="hsim-row"><label for="hsim_model">Model</label><input type="text" id="hsim_model" class="hsim-input" list="hsim_models" style="width:60%;" placeholder="输入或选择模型"><datalist id="hsim_models"></datalist></div>
        <button id="hsim_fetch" class="hsim-btn" type="button">⬇️ 拉取模型列表</button>
      </div>
      <hr class="hsim-divider">
      <div class="hsim-row">
        <label for="hsim_theme_toggle">🌙 / ☀️ 日夜模式</label>
        <button type="button" id="hsim_theme_toggle" class="hsim-btn-circle" style="width:auto; height:32px; padding:0 14px; border-radius:16px;">${initialTheme === 'light' ? '☀️ 浅色' : '🌙 深色'}</button>
      </div>
      <div class="hsim-row">
        <label for="hsim_accent">主题强调色 (${initialTheme === 'light' ? '日间' : '夜间'}模式专属)</label>
        <input type="color" id="hsim_accent" value="${initialAccent}" style="width:44px; height:32px; padding:0; border:none; border-radius:8px; cursor:pointer; background:rgba(0,0,0,0);">
      </div>
      <div style="font-size:0.8em; opacity:0.7; margin:10px 0 6px;">已保存的配色方案(点色块套用)</div>
      <div id="hsim_preset_list" style="display:flex; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
        ${(s.accentPresets && s.accentPresets.length) ? s.accentPresets.map(c => `
          <span class="hsim-preset-swatch" data-color="${c}" style="width:28px; height:28px; border-radius:50%; background:${c}; border:2px solid rgba(255,255,255,0.3); cursor:pointer; display:inline-block; position:relative;" title="${c}">
            <button type="button" class="hsim-preset-del" data-color="${c}" title="删除这个配色" style="position:absolute; top:-6px; right:-6px; width:16px; height:16px; border-radius:50%; background:#ef4444; color:#fff; border:none; font-size:10px; line-height:1; cursor:pointer; padding:0;">✕</button>
          </span>`).join('') : '<span style="font-size:0.8em; opacity:0.5;">(暂无，点下面"保存当前配色"试试)</span>'}
      </div>
      <div style="display:flex; gap:8px;">
        <button type="button" id="hsim_preset_save" class="hsim-btn" style="flex:1; margin-top:0; background:rgba(var(--hsim-accent-rgb),0.15); color:var(--hsim-panel-text); box-shadow:none;">+ 保存当前配色</button>
        <button type="button" id="hsim_theme_reset" class="hsim-btn" style="flex:1; margin-top:0; background:rgba(0,0,0,0); border:1px solid rgba(var(--hsim-accent-rgb),0.3); color:var(--hsim-panel-text); box-shadow:none;">🔄 重置默认</button>
      </div>
      <hr class="hsim-divider">
      <details class="hsim-intro-details">
        <summary>💾 设置的导出/导入 <span class="hsim-intro-toggle-text">(备份或转移到其它设备)</span></summary>
        <div style="padding-top:8px;">
          <div style="font-size:0.78em; opacity:0.7; margin-bottom:6px;">导出内容: 模板版本、自定义字段、每字段自定义提示词、主题配色等全局设置; 不含具体人物数据(那些按对话单独保存, 不在这里)。</div>
          <textarea id="hsim_export_area" class="hsim-input" rows="4" readonly style="width:100%; font-size:0.72em; margin-bottom:6px; box-sizing:border-box;" placeholder="点下面按钮生成"></textarea>
          <div style="display:flex; gap:8px;">
            <button type="button" id="hsim_export_gen" class="hsim-btn" style="flex:1; margin-top:0; background:rgba(var(--hsim-accent-rgb),0.15); color:var(--hsim-panel-text); box-shadow:none;">📤 生成</button>
            <button type="button" id="hsim_export_copy" class="hsim-btn" style="flex:1; margin-top:0; background:rgba(var(--hsim-accent-rgb),0.15); color:var(--hsim-panel-text); box-shadow:none;">📋 复制</button>
          </div>
          <hr class="hsim-divider" style="margin:14px 0;">
          <div style="font-size:0.78em; opacity:0.7; margin-bottom:6px;">导入: 粘贴之前导出的 JSON, 会覆盖当前的模板版本/自定义字段/配色等全局设置(不影响已有的人物数据)。</div>
          <textarea id="hsim_import_area" class="hsim-input" rows="4" style="width:100%; font-size:0.72em; margin-bottom:6px; box-sizing:border-box;" placeholder="粘贴导出的 JSON 到这里"></textarea>
          <button type="button" id="hsim_import_apply" class="hsim-btn" style="margin-top:0; background:rgba(0,0,0,0); border:1px solid rgba(var(--hsim-accent-rgb),0.3); color:var(--hsim-panel-text); box-shadow:none;">📥 导入并应用</button>
        </div>
      </details>
      <hr class="hsim-divider">
      <button type="button" id="hsim_settings_clear" class="hsim-btn" style="background:linear-gradient(135deg,#ef4444,#b91c1c); margin-top:0; padding:6px 10px; font-size:0.82em;">🗑️ 清空本局记录</button>
      <div style="display:flex; gap:8px; margin-top:14px;">
        <button type="button" id="hsim_settings_save" class="hsim-btn" style="flex:1; margin-top:0;">💾 保存</button>
        <button type="button" id="hsim_settings_close" class="hsim-btn" style="flex:1; margin-top:0; background:rgba(0,0,0,0); border:1px solid rgba(var(--hsim-accent-rgb),0.3); color:var(--hsim-panel-text); box-shadow:none;">✕ 关闭</button>
      </div>
    </div>`;

  const $info = showSidePanel(html, 'settings');
  let pendingTheme = initialTheme;
  let pendingAccentLight = (initialTheme === 'light' && live) ? live.accent
    : (/^#[0-9a-fA-F]{6}$/.test(s.accentColorLight || '') ? s.accentColorLight : DEFAULT_SETTINGS.accentColorLight);
  let pendingAccentDark = (initialTheme === 'dark' && live) ? live.accent
    : (/^#[0-9a-fA-F]{6}$/.test(s.accentColorDark || '') ? s.accentColorDark : DEFAULT_SETTINGS.accentColorDark);

  const fillCustomFields = async () => {
    const src = $info.find('#hsim_source').val();
    if (src === 'tavern') { $info.find('#hsim_custom').slideUp(200); return; }
    $info.find('#hsim_custom').slideDown(200);
    const cur = await getSettings();
    const ep = (cur.endpoints || {})[src] || { url: '', key: '', model: '' };
    $info.find('#hsim_url').val(ep.url || '');
    $info.find('#hsim_key').val(ep.key || '');
    $info.find('#hsim_model').val(ep.model || '');
  };
  // 用命名空间, 避免每次打开这个面板都重复叠加事件监听
  $info.off('.hsimSettings');
  $info.on('change.hsimSettings', '#hsim_source', fillCustomFields);
  $info.on('click.hsimSettings', '#hsim_fetch', async () => {
    const src = $info.find('#hsim_source').val();
    if (src === 'tavern') { toastr.info('跟随酒馆连接时无需拉取模型'); return; }
    const $btn = $info.find('#hsim_fetch');
    const oldText = $btn.text();
    $btn.text('⏳ 拉取中...').prop('disabled', true);
    try {
      const ep = { url: $info.find('#hsim_url').val(), key: $info.find('#hsim_key').val(), model: $info.find('#hsim_model').val() };
      const models = await fetchModels(src, ep);
      const dl = $info.find('#hsim_models').empty();
      models.forEach(m => dl.append(`<option value="${m}"></option>`));
      toastr.info(`拉取到 ${models.length} 个模型`);
    } finally {
      $btn.text(oldText).prop('disabled', false);
    }
  });
  // 日夜模式: 点一下就切换, 并把取色器换成"那个模式自己的"颜色(两套颜色分开记, 不互相覆盖)
  $info.on('click.hsimSettings', '#hsim_theme_toggle', async () => {
    pendingTheme = pendingTheme === 'light' ? 'dark' : 'light';
    $info.find('#hsim_theme_toggle').text(pendingTheme === 'light' ? '☀️ 浅色' : '🌙 深色');
    $info.find('label[for="hsim_accent"]').text(`主题强调色 (${pendingTheme === 'light' ? '日间' : '夜间'}模式专属)`);
    const shownColor = pendingTheme === 'light' ? pendingAccentLight : pendingAccentDark;
    $info.find('#hsim_accent').val(shownColor);
    applyTheme({ theme: pendingTheme, accentColorLight: pendingAccentLight, accentColorDark: pendingAccentDark });
  });
  // 强调色: 拖动取色器时就实时预览, 且只改当前选中模式(日/夜)对应的那一份颜色
  $info.on('input.hsimSettings', '#hsim_accent', () => {
    const val = $info.find('#hsim_accent').val();
    if (pendingTheme === 'light') pendingAccentLight = val; else pendingAccentDark = val;
    applyTheme({ theme: pendingTheme, accentColorLight: pendingAccentLight, accentColorDark: pendingAccentDark });
  });
  $info.on('click.hsimSettings', '#hsim_settings_clear', () => clearStates());
  $info.on('click.hsimSettings', '#hsim_export_gen', async () => {
    const cur = await getSettings();
    const exportable = {
      templatePresets: getTemplatePresets(cur),
      fieldPrompts: cur.fieldPrompts || {},
      customFields: cur.customFields || [],
      theme: cur.theme,
      accentColorLight: cur.accentColorLight,
      accentColorDark: cur.accentColorDark,
      accentPresets: cur.accentPresets || [],
      interval: cur.interval,
      maxWindowFloors: cur.maxWindowFloors,
      maxTimelineLen: cur.maxTimelineLen,
      source: cur.source,
    };
    $info.find('#hsim_export_area').val(JSON.stringify(exportable, null, 2));
    toastr.success('已生成，可以复制了');
  });
  $info.on('click.hsimSettings', '#hsim_export_copy', async () => {
    const $area = $info.find('#hsim_export_area');
    const text = $area.val();
    if (!text) { toastr.warning('先点"生成"'); return; }
    try {
      await navigator.clipboard.writeText(text);
      toastr.success('已复制到剪贴板');
    } catch (e) {
      $area[0].select();
      toastr.info('自动复制失败，文字已帮你选中，手动复制一下');
    }
  });
  $info.on('click.hsimSettings', '#hsim_import_apply', async () => {
    const raw = String($info.find('#hsim_import_area').val() || '').trim();
    if (!raw) { toastr.warning('先粘贴要导入的内容'); return; }
    let parsed;
    try { parsed = JSON.parse(raw); } catch (e) { toastr.error('不是合法的 JSON，导入失败'); return; }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) { toastr.error('格式不对，导入失败'); return; }
    await saveSettings(parsed);
    toastr.success('导入成功，重新打开设置/模板面板即可看到');
    await renderFloatPanel();
    closeSidePanel();
  });

  const rerenderPresets = (presets) => {
    const html2 = (presets && presets.length) ? presets.map(c => `
      <span class="hsim-preset-swatch" data-color="${c}" style="width:28px; height:28px; border-radius:50%; background:${c}; border:2px solid rgba(255,255,255,0.3); cursor:pointer; display:inline-block; position:relative;" title="${c}">
        <button type="button" class="hsim-preset-del" data-color="${c}" title="删除这个配色" style="position:absolute; top:-6px; right:-6px; width:16px; height:16px; border-radius:50%; background:#ef4444; color:#fff; border:none; font-size:10px; line-height:1; cursor:pointer; padding:0;">✕</button>
      </span>`).join('') : '<span style="font-size:0.8em; opacity:0.5;">(暂无，点下面"保存当前配色"试试)</span>';
    $info.find('#hsim_preset_list').html(html2);
  };

  // 点色块 = 套到"当前选中模式"上预览(不立即保存, 还是要点"保存"才生效); 预设色块本身不分日夜, 存的就是一个颜色
  $info.on('click.hsimSettings', '.hsim-preset-swatch', (e) => {
    const color = $(e.currentTarget).data('color');
    if (!color) return;
    if (pendingTheme === 'light') pendingAccentLight = color; else pendingAccentDark = color;
    $info.find('#hsim_accent').val(color);
    applyTheme({ theme: pendingTheme, accentColorLight: pendingAccentLight, accentColorDark: pendingAccentDark });
  });
  // 删除预设色块: 立即保存(不需要走主保存按钮), 因为这只是管理预设列表本身
  $info.on('click.hsimSettings', '.hsim-preset-del', async (e) => {
    e.stopPropagation();
    const color = $(e.currentTarget).data('color');
    const cur = await getSettings();
    const next = (cur.accentPresets || []).filter(c => c !== color);
    await saveSettings({ accentPresets: next });
    rerenderPresets(next);
  });
  // 保存当前取色器里的颜色为一个新预设
  $info.on('click.hsimSettings', '#hsim_preset_save', async () => {
    const color = $info.find('#hsim_accent').val();
    if (!/^#[0-9a-fA-F]{6}$/.test(color || '')) { toastr.warning('颜色格式不对'); return; }
    const cur = await getSettings();
    const list = cur.accentPresets || [];
    if (list.includes(color)) { toastr.info('这个颜色已经保存过了'); return; }
    if (list.length >= 8) { toastr.warning('最多保存 8 个配色, 先删几个再存'); return; }
    const next = [...list, color];
    await saveSettings({ accentPresets: next });
    rerenderPresets(next);
    toastr.success('配色已保存');
  });
  // 重置默认: 把"当前选中模式"的颜色重置回该模式自己的出厂默认值(日间=淡金色, 夜间=暗紫色), 仍需点"保存"才真正写入
  $info.on('click.hsimSettings', '#hsim_theme_reset', () => {
    const def = pendingTheme === 'light' ? DEFAULT_SETTINGS.accentColorLight : DEFAULT_SETTINGS.accentColorDark;
    if (pendingTheme === 'light') pendingAccentLight = def; else pendingAccentDark = def;
    $info.find('#hsim_accent').val(def);
    applyTheme({ theme: pendingTheme, accentColorLight: pendingAccentLight, accentColorDark: pendingAccentDark });
    toastr.info(`已重置为${pendingTheme === 'light' ? '日间' : '夜间'}模式的默认配色(预览中), 点"保存"才会真正生效`);
  });
  $info.on('click.hsimSettings', '#hsim_settings_save', async () => {
    const src = $info.find('#hsim_source').val();
    // 保存前把取色器当前显示的颜色写回对应模式的变量, 确保没漏掉最后一次编辑
    if (pendingTheme === 'light') pendingAccentLight = $info.find('#hsim_accent').val();
    else pendingAccentDark = $info.find('#hsim_accent').val();
    const patch = {
      enabled: $info.find('#hsim_enabled').prop('checked'),
      followFloorTime: $info.find('#hsim_follow').prop('checked'),
      autoTimeline: $info.find('#hsim_autotl').prop('checked'),
      maxInject: parseInt($info.find('#hsim_maxinject').val(), 10) || DEFAULT_SETTINGS.maxInject,
      interval: parseInt($info.find('#hsim_interval').val(), 10) || DEFAULT_SETTINGS.interval,
      maxWindowFloors: parseInt($info.find('#hsim_window').val(), 10) || DEFAULT_SETTINGS.maxWindowFloors,
      maxTimelineLen: parseInt($info.find('#hsim_tl').val(), 10) || DEFAULT_SETTINGS.maxTimelineLen,
      // temperature 不再在设置面板里暴露给用户改, 内部一直用 DEFAULT_SETTINGS.temperature 这个固定值
      source: src,
      theme: pendingTheme,
      accentColorLight: /^#[0-9a-fA-F]{6}$/.test(pendingAccentLight || '') ? pendingAccentLight : DEFAULT_SETTINGS.accentColorLight,
      accentColorDark: /^#[0-9a-fA-F]{6}$/.test(pendingAccentDark || '') ? pendingAccentDark : DEFAULT_SETTINGS.accentColorDark,
    };
    if (src !== 'tavern') {
      const endpoints = Object.assign({}, s.endpoints);
      endpoints[src] = { url: String($info.find('#hsim_url').val() || '').trim(), key: cleanKey($info.find('#hsim_key').val()), model: String($info.find('#hsim_model').val() || '').trim() };
      patch.endpoints = endpoints;
    }
    await saveSettings(patch);
    const saved = await getSettings();
    applyTheme(saved);
    toastr.success('✅ 设置已保存');
    closeSidePanel();
  });
  $info.on('click.hsimSettings', '#hsim_settings_close', async () => {
    const saved = await getSettings();
    applyTheme(saved); // 撤销未保存的主题/强调色预览
    closeSidePanel();
  });
  setTimeout(fillCustomFields, 0);
}
