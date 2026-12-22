// 从旧的酒馆助手脚本过渡: 提醒停用旧脚本, 征得同意后取下它建的世界书。
import { APP } from './constants.js';
import { getSettings, saveSettings } from './storage.js';
import { ctx } from './tavern.js';

let warned = false;
export function warnIfOldScriptRunning() {
  if (warned || !document.querySelector('#hfs-island')) return;
  warned = true;
  toastr.warning('旧脚本「历史人物创作状态」还开着，请到酒馆助手里停用它，否则会重复更新。', '历史模拟器', { timeOut: 15000 });
}
let asking = false;
export async function offerRemoveOldWorldbook() {
  const c = ctx();
  if (asking) return;
  if (c.characterId === undefined || !c.name2) return;
  const book = `${String(c.name2).replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, '').slice(0, 20) || 'character'}-创作状态`;
  const [{ world_info }, { getCharaFilename }] = await Promise.all([import('/scripts/world-info.js'), import('/scripts/utils.js')]);
  const file = getCharaFilename(c.characterId);
  const lore = (world_info.charLore || []).find(e => e.name === file);
  if (!lore || !(lore.extraBooks || []).includes(book)) return;
  const s = await getSettings();
  if ((s.keepOldBooks || []).includes(book)) return;
  asking = true;
  const yes = await c.callGenericPopup(
    `<p>这张角色卡还挂着旧脚本建的世界书「${book}」。</p><p>插件已经不用它了。留着会重复，里面还可能有未来的内容。</p><p>要从角色卡上取下它吗？世界书文件会保留。</p>`,
    c.POPUP_TYPE.CONFIRM, '', { okButton: '取下', cancelButton: '先留着' });
  asking = false;
  if (yes) {
    lore.extraBooks = lore.extraBooks.filter(b => b !== book);
    c.saveSettingsDebounced();
    toastr.success('已取下旧世界书');
  } else {
    await saveSettings({ keepOldBooks: [...(s.keepOldBooks || []), book] });
  }
}
