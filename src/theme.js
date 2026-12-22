import { DEFAULT_SETTINGS } from './constants.js';

export function hexToRgbStr(hex) {
  const h = String(hex || '#a855f7').replace('#', '');
  const r = parseInt(h.substring(0, 2), 16) || 0;
  const g = parseInt(h.substring(2, 4), 16) || 0;
  const b = parseInt(h.substring(4, 6), 16) || 0;
  return `${r},${g},${b}`;
}

export function shadeColor(hex, percent) {
  const h = String(hex || '#a855f7').replace('#', '');
  let r = parseInt(h.substring(0, 2), 16) || 0;
  let g = parseInt(h.substring(2, 4), 16) || 0;
  let b = parseInt(h.substring(4, 6), 16) || 0;
  const adj = (v) => Math.min(255, Math.max(0, Math.round(v + (percent / 100) * 255)));
  r = adj(r); g = adj(g); b = adj(b);
  return '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
}

export function getEffectiveAccent(s) {
  const raw = s.theme === 'light' ? s.accentColorLight : s.accentColorDark;
  const fallback = s.theme === 'light' ? DEFAULT_SETTINGS.accentColorLight : DEFAULT_SETTINGS.accentColorDark;
  return /^#[0-9a-fA-F]{6}$/.test(raw || '') ? raw : fallback;
}

export function applyTheme(s) {
  try {
    const accent = getEffectiveAccent(s);
    // 不用 document.documentElement —— 酒馆助手脚本常跑在独立 iframe 里, 那个 html
    // 和 $('body').append(...) 实际插入元素的那个文档很可能不是同一个, 设置了也没用。
    // $('body') 已经证明能正确桥接到看得见的那个文档(悬浮岛就是这么插进去的), 所以直接用它。
    const $body = $('body');
    if (!$body.length) return;
    const bodyEl = $body[0];
    bodyEl.style.setProperty('--hsim-accent', accent);
    bodyEl.style.setProperty('--hsim-accent-rgb', hexToRgbStr(accent));
    bodyEl.style.setProperty('--hsim-accent-dark', shadeColor(accent, -25));
    bodyEl.style.setProperty('--hsim-accent-light', shadeColor(accent, 25));
    // 专门给"文字颜色"用的变体: 深色模式背景暗, 文字要加亮才看得清;
    // 浅色模式背景亮, 文字反而要加深(尤其淡金色这种本来就浅的强调色, 再加亮基本等于白色)。
    bodyEl.style.setProperty('--hsim-accent-text', s.theme === 'light' ? shadeColor(accent, -40) : shadeColor(accent, 25));
    $body.toggleClass('hsim-theme-light', s.theme === 'light');
  } catch (e) {
    console.error('[历史模拟器] applyTheme', e);
  }
}
