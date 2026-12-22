import { chatComplete } from './api.js';
import { TYPE_ICON } from './constants.js';
import { refreshInjection } from './inject.js';
import { closeSidePanel, renderFloatPanel, showSidePanel } from './panel.js';
import { getData, getSettings, saveData } from './storage.js';
import { normalizeDateText, parseDateRange } from './time.js';
import { buildNotYetPrompt, mergeNotYet, parseNotYetJson } from './timeline.js';
import { escapeHtml } from './util.js';

export async function openNotYetDialog() {
  const data = await getData();
  const names = Object.keys(data.figures);

  const rowHtml = (n) => {
    const f = data.figures[n];
    const locked = !!f.not_yet_locked;
    return `
      <label class="hsim-tpl-check-row" data-name="${escapeHtml(n)}" style="display:flex; align-items:center; gap:10px; padding:8px 4px; cursor:${locked ? 'default' : 'pointer'}; opacity:${locked ? 0.5 : 1};">
        <input type="checkbox" class="hsim-ny-check hsim-check" data-name="${escapeHtml(n)}" ${locked ? 'disabled' : ''} style="flex-shrink:0;">
        <span style="flex:1;">${TYPE_ICON[f.type] || '👤'} ${escapeHtml(n)}</span>
        <button type="button" class="hsim-btn-circle hsim-ny-lock" data-name="${escapeHtml(n)}" title="${locked ? '已锁定, 点击解锁' : '点击锁定(锁定后不会被重新生成覆盖)'}" style="width:26px; height:26px; flex-shrink:0; background:${locked ? 'rgba(239,68,68,0.25)' : 'rgba(34,197,94,0.2)'}; color:${locked ? '#f87171' : '#4ade80'};">${locked ? '🔒' : '🔓'}</button>
      </label>`;
  };

  const html = `
    <div class="hsim-panel hsim-scroll" style="max-height:60vh;">
      <h3>生成历史时间线</h3>
      <details class="hsim-intro-details" style="margin-bottom:14px;">
        <summary>ℹ️ 说明 <span class="hsim-intro-toggle-text hsim-intro-toggle-open">(点击收起)</span><span class="hsim-intro-toggle-text hsim-intro-toggle-closed">(点击展开)</span></summary>
        <div style="font-size:0.85em; opacity:0.85; line-height:1.6; padding-top:6px;">
          搜索/调用 AI 已知的真实历史资料, 围绕指定时间点把每个勾选的人物的经历分成两份:
          <b>已经发生</b>(代表作品/去过的地方/重要经历/已表现出的怪癖, 可安全展示) 和
          <b>尚未发生</b>(时间禁区, 之后才会发生的事件/才会形成的怪癖, 防止剧情提前用到)，均精确到月份。
          怪癖类条目会额外判断大致从什么时候开始、是持续至今/终生还是后来就停止了。<br>
          "已经发生"里, AI 会对当前时间点往前推 12 个月单独写得更细密(月份级别的具体事件),
          卡片里会拆出一个独立的【最近一年】区块; 如果某条事件代表创作风格/理念、财富、爱好、
          居所等发生了实质转折, 会额外标记出来, 汇总到【转变时间线】区块。<br>
          🔒 锁定的人物不会被覆盖(也没法勾选)，需要先点解锁；点🔓可以锁定一个已经核对没问题的人物。<br>
          平时不用手动点: 人物出场后会自动生成, 时间自动取自楼层。这里用来重新生成或补漏。<br>
          仅对有可靠公开史料的真实历史人物有效; 虚构角色 AI 会提示史料不可靠, 可以用"编辑字段"手动填写。
        </div>
      </details>
      ${names.length ? `
        <label style="display:flex; align-items:center; gap:10px; padding:8px 4px; margin-bottom:4px; border-bottom:1px solid rgba(var(--hsim-accent-rgb),0.2); cursor:pointer; font-weight:600;">
          <input type="checkbox" id="hsim_ny_selectall" class="hsim-check">
          <span>全选(仅未锁定的)</span>
        </label>
        <div id="hsim_ny_list">${names.map(rowHtml).join('')}</div>
      ` : `<div style="opacity:0.6; padding:8px 0;">还没有记录任何人物, 先聊几轮剧情或点▶️"立即更新"</div>`}
      <div class="hsim-row" style="margin-top:14px;">
        <label for="hsim_ny_date">当前故事时间点(年-月 或 年-月-日, 适用于所有勾选的人物)</label>
        <input type="text" id="hsim_ny_date" class="hsim-input" style="width:40%;" placeholder="例如: 1889-08" value="${escapeHtml(data.currentDate || '')}">
      </div>
      <div id="hsim_ny_progress" style="font-size:0.8em; opacity:0.75; margin-top:6px; display:none;"></div>
      <div style="display:flex; gap:8px; margin-top:14px;">
        <button type="button" id="hsim_ny_generate" class="hsim-btn" style="flex:1; margin-top:0;">🕰️ 生成</button>
        <button type="button" id="hsim_ny_close" class="hsim-btn" style="flex:1; margin-top:0; background:rgba(0,0,0,0); border:1px solid rgba(var(--hsim-accent-rgb),0.3); color:var(--hsim-panel-text); box-shadow:none;">✕ 关闭</button>
      </div>
    </div>`;

  const $info = showSidePanel(html, 'notyet');
  $info.off('.hsimNotYet');
  $info.on('click.hsimNotYet', '#hsim_ny_close', () => closeSidePanel());

  $info.on('change.hsimNotYet', '#hsim_ny_selectall', (e) => {
    const checked = $(e.currentTarget).prop('checked');
    $info.find('.hsim-ny-check:not(:disabled)').prop('checked', checked);
  });

  // 锁定/解锁: 立即保存, 不需要走主"生成"按钮; 锁定的人物同时会自动取消勾选、禁用复选框
  $info.on('click.hsimNotYet', '.hsim-ny-lock', async (e) => {
    e.preventDefault();
    const name = $(e.currentTarget).data('name');
    const data2 = await getData();
    const f = data2.figures[name];
    if (!f) return;
    f.not_yet_locked = !f.not_yet_locked;
    let anchorSynced = false;
    const autoTime = (await getSettings()).followFloorTime && (data2.dateSource === 'bbs' || data2.dateSource === 'header');
    if (f.not_yet_locked && f.not_yet_as_of && !autoTime) { // 时间已经自动跟随楼层时, 锁定不改时间
      // 锁定 = 你确认过这个人物的时间线没问题了, 顺带把这个"基准时间点"同步成全局的当前时间锚点
      // (剧情里已经有更精确的日期、且就落在这个基准时间内时, 保留更精确的那个)
      const cur = parseDateRange(data2.currentDate), base = parseDateRange(f.not_yet_as_of);
      if (!(cur && base && cur.min >= base.min && cur.max <= base.max)) {
        data2.currentDate = f.not_yet_as_of;
        anchorSynced = true;
      }
    }
    await saveData(data2);
    await refreshInjection(data2);
    const $row = $info.find(`.hsim-tpl-check-row[data-name="${CSS.escape(String(name))}"]`);
    const $check = $row.find('.hsim-ny-check');
    const $btn = $row.find('.hsim-ny-lock');
    if (f.not_yet_locked) {
      $check.prop('checked', false).prop('disabled', true);
      $row.css({ cursor: 'default', opacity: 0.5 });
      $btn.text('🔒').attr('title', '已锁定, 点击解锁').css({ background: 'rgba(239,68,68,0.25)', color: '#f87171' });
      toastr.info(`「${name}」已锁定, 不会再被覆盖${anchorSynced ? `; 时间锚点已同步为 ${f.not_yet_as_of}` : ''}`);
    } else {
      $check.prop('disabled', false);
      $row.css({ cursor: 'pointer', opacity: 1 });
      $btn.text('🔓').attr('title', '点击锁定(锁定后不会被重新生成覆盖)').css({ background: 'rgba(34,197,94,0.2)', color: '#4ade80' });
      toastr.info(`「${name}」已解锁`);
    }
    await renderFloatPanel();
  });

  $info.on('click.hsimNotYet', '#hsim_ny_generate', async () => {
    const asOfRaw = String($info.find('#hsim_ny_date').val() || '').trim();
    const asOf = normalizeDateText(asOfRaw);
    const selected = [];
    $info.find('.hsim-ny-check:checked').each(function () { selected.push($(this).data('name')); });
    if (!selected.length) { toastr.warning('请至少勾选一个人物'); return; }
    if (!asOfRaw) { toastr.warning('请填写当前故事时间点'); return; }
    if (!asOf) { toastr.warning('认不出这个日期, 请写成 1889-08 或 1889-08-30'); return; }

    const $btn = $info.find('#hsim_ny_generate');
    const $progress = $info.find('#hsim_ny_progress');
    const oldText = $btn.text();
    $btn.prop('disabled', true);
    $progress.show();

    let okCount = 0, warnCount = 0, failCount = 0;
    for (let i = 0; i < selected.length; i++) {
      const name = String(selected[i]);
      $btn.text(`⏳ ${i + 1}/${selected.length}`);
      $progress.text(`正在为「${name}」生成... (${i + 1}/${selected.length})`);
      try {
        const msgs = buildNotYetPrompt(name, asOf);
        const res = await chatComplete(msgs);
        const parsed = parseNotYetJson(res, asOf);
        const data2 = await getData();
        if (data2.figures[name] && data2.figures[name].not_yet_locked) {
          warnCount++; // 生成过程中被锁了(比如另一个面板操作), 跳过写入
          continue;
        }
        mergeNotYet(data2, name, parsed);
        await saveData(data2);
        await refreshInjection(data2);
        if (!parsed.reliable) warnCount++; else okCount++;
      } catch (e) {
        failCount++;
        console.error('[历史模拟器] not-yet batch', name, e);
      }
    }

    $progress.text(`完成: 成功 ${okCount} · 史料不足 ${warnCount} · 失败 ${failCount}`);
    if (failCount) toastr.error(`${failCount} 个人物生成失败, 详见控制台`);
    if (okCount || warnCount) toastr.success(`时间线生成完毕 (成功 ${okCount}, 史料不足 ${warnCount})`);
    await renderFloatPanel();
    $btn.prop('disabled', false).text(oldText);
    setTimeout(() => { closeSidePanel(); }, 900);
  });
}
