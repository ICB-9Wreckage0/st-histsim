// 历史模拟器: 入口。只负责把各模块接到酒馆的事件上。
import { APP } from './src/constants.js';
import { refreshInjection } from './src/inject.js';
import { offerRemoveOldWorldbook, warnIfOldScriptRunning } from './src/legacy.js';
import { followStoryTime } from './src/time.js';
import { onChatChanged, onMessageDeletedOrSwiped, onMessageReceived } from './src/main.js';
import { ensureFloatPanel, resetIslandPosition } from './src/panel.js';
import { getSettings } from './src/storage.js';
import { ctx, EV, eventOn } from './src/tavern.js';
import { applyTheme } from './src/theme.js';

/** 酒馆每次组装提示词之前调用: 按这一刻的聊天内容决定带上哪些人物 */
globalThis.histsimInterceptor = async function (chat) {
  try { await refreshInjection(null, chat); } catch (e) { console.error('[历史模拟器] 注入失败', e); }
};

function addSettingsDrawer() {
  if (document.getElementById(`${APP}_drawer`)) return;
  $('#extensions_settings2').append(`
    <div id="${APP}_drawer" class="inline-drawer">
      <div class="inline-drawer-toggle inline-drawer-header"><b>历史模拟器</b><div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div></div>
      <div class="inline-drawer-content">
        <p>功能都在屏幕上的 🎨 圆形按钮里。</p>
        <div id="${APP}_home" class="menu_button">找不到按钮？点这里放回右上角</div>
      </div>
    </div>`);
  $(`#${APP}_home`).on('click', resetIslandPosition);
}

jQuery(async () => {
  try {
    const ev = EV();
    eventOn(ev.CHARACTER_MESSAGE_RENDERED || ev.MESSAGE_RECEIVED, onMessageReceived); // 等消息显示出来再动手
    eventOn(ev.MESSAGE_DELETED, onMessageDeletedOrSwiped);
    eventOn(ev.MESSAGE_SWIPED, onMessageDeletedOrSwiped);
    eventOn(ev.MESSAGE_EDITED, () => followStoryTime());
    eventOn(ev.CHAT_CHANGED, async () => {
      await onChatChanged();
      warnIfOldScriptRunning();
      if ((ctx().chat || []).length) await offerRemoveOldWorldbook();
    });
    applyTheme(await getSettings());
    ensureFloatPanel();
    addSettingsDrawer();
    await onChatChanged();
    setTimeout(warnIfOldScriptRunning, 8000);
    console.log('[历史模拟器] 已加载');
  } catch (e) {
    toastr.error('历史模拟器启动失败: ' + e.message);
    console.error('[历史模拟器] 启动失败', e);
  }
});
