export const HSIM_STYLES = `
<style>
.hsim-panel { text-align: left; font-family: 'Segoe UI', system-ui, sans-serif; color: inherit; }
.hsim-scroll { max-height: 65vh; overflow-y: auto; overflow-x: hidden; -webkit-overflow-scrolling: touch; overscroll-behavior: contain; padding-right: 5px; }
.hsim-scroll::-webkit-scrollbar { width: 5px; }
.hsim-scroll::-webkit-scrollbar-track { background: rgba(var(--hsim-accent-rgb), 0.05); border-radius: 10px; }
.hsim-scroll::-webkit-scrollbar-thumb { background: rgba(var(--hsim-accent-rgb), 0.3); border-radius: 10px; }
.hsim-panel h3 { margin-top: 0; margin-bottom: 20px; font-weight: 600; color: var(--hsim-accent-text); border-bottom: 2px solid rgba(var(--hsim-accent-rgb), 0.2); padding-bottom: 8px; }
.hsim-row { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; padding: 8px 12px; background: rgba(var(--hsim-accent-rgb), 0.05); border-radius: 12px; }
.hsim-row label { margin: 0; font-weight: 500; font-size: 0.95em; flex: 1; }
.hsim-input, .hsim-select { background: var(--hsim-input-bg) !important; color: var(--hsim-panel-text) !important; border: 1px solid rgba(var(--hsim-accent-rgb), 0.3) !important; border-radius: 24px !important; padding: 6px 14px; font-family: inherit; font-size: 0.9em; outline: none; box-sizing: border-box; -webkit-text-fill-color: var(--hsim-panel-text); }
.hsim-input::placeholder { color: var(--hsim-panel-text); opacity: 0.4; }
.hsim-input:focus, .hsim-select:focus { border-color: var(--hsim-accent); box-shadow: 0 0 0 3px rgba(var(--hsim-accent-rgb), 0.2); }
.hsim-input-num { width: 80px; text-align: center; }
.hsim-switch {
  position: relative;
  display: inline-flex;
  align-items: center;
  box-sizing: border-box;
  width: 40px; min-width: 40px; max-width: 40px;
  height: 22px; min-height: 22px; max-height: 22px;
  flex-grow: 0; flex-shrink: 0; flex-basis: 40px;
  margin-left: 10px;
  overflow: hidden; /* 兜底: 就算别的规则出问题, 内部滑块也不会撑出这个盒子 */
  border-radius: 999px;
}
.hsim-switch input { display: none !important; }
.hsim-slider { position: absolute; cursor: pointer; top:0; left:0; right:0; bottom:0; background-color: rgba(128,128,128,0.3); transition: .3s; border-radius: 999px; }
.hsim-slider:before { position:absolute; content:""; height:16px; width:16px; left:3px; top:3px; background:white; transition:.3s; border-radius:50%; box-shadow:0 1px 3px rgba(0,0,0,0.25); }
input:checked + .hsim-slider { background-color: var(--hsim-accent); }
input:checked + .hsim-slider:before { transform: translateX(18px); }
.hsim-divider { border:0; height:1px; background: linear-gradient(to right, transparent, rgba(var(--hsim-accent-rgb),0.3), transparent); margin: 20px 0; }
.hsim-intro-details summary { cursor: pointer; font-size: 0.85em; opacity: 0.75; list-style: none; user-select: none; }
.hsim-intro-details summary::-webkit-details-marker { display: none; }
.hsim-intro-details[open] summary { opacity: 0.95; margin-bottom: 2px; }
.hsim-intro-toggle-text { opacity: 0.55; }
.hsim-intro-details:not([open]) .hsim-intro-toggle-open { display: none; }
.hsim-intro-details[open] .hsim-intro-toggle-closed { display: none; }
.hsim-btn { background: linear-gradient(135deg, var(--hsim-accent), var(--hsim-accent-dark)); color:white; border:none; border-radius:24px; padding:10px 16px; font-weight:600; cursor:pointer; box-shadow:0 4px 10px rgba(var(--hsim-accent-rgb),0.3); display:block; width:100%; margin-top:15px; }
.hsim-details { background: rgba(var(--hsim-accent-rgb),0.03); border:1px solid rgba(var(--hsim-accent-rgb),0.2); border-radius:12px; margin-bottom:12px; overflow:hidden; }
.hsim-details summary { padding:12px 16px; font-weight:600; color:var(--hsim-accent-text); cursor:pointer; background: rgba(var(--hsim-accent-rgb),0.05); user-select:none; }
.hsim-details summary::-webkit-details-marker { display:none; }
.hsim-content { padding:16px; font-size:0.95em; line-height:1.7; }
.hsim-tag { display:inline-block; padding:2px 10px; border-radius:12px; background: rgba(var(--hsim-accent-rgb),0.15); color:var(--hsim-accent-dark); font-size:0.8em; margin-right:6px; }
.hsim-btn-circle { background: rgba(var(--hsim-accent-rgb),0.12); border:1px solid rgba(var(--hsim-accent-rgb),0.3); border-radius:50%; color: var(--hsim-panel-text); cursor:pointer; display:flex; align-items:center; justify-content:center; font-size:0.85em; padding:0; }
.hsim-btn-circle:hover { background: rgba(var(--hsim-accent-rgb),0.25); }
/* 自绘勾选框: 不依赖浏览器/系统的原生 checkbox 外观(那个东西在不同平台/主题下表现很不一致,
   之前靠 accent-color 调过好几次都没能稳定解决浅色模式下"选中状态看不清"的问题)。
   appearance:none 彻底接管, 未选中/已选中两种状态的颜色都自己定义, 保证深浅两种主题下都有把握的对比度。 */
.hsim-check {
  appearance: none; -webkit-appearance: none;
  width: 18px; height: 18px;
  border: 2px solid var(--hsim-accent-dark);
  border-radius: 5px;
  background: var(--hsim-input-bg);
  cursor: pointer;
  position: relative;
  flex-shrink: 0;
  margin: 0;
  transition: background .15s ease, border-color .15s ease;
}
.hsim-check:checked {
  /* 用 --hsim-accent-text: 深色模式下这个变量本来就是"加亮"过的强调色, 浅色模式下是"加深"过的——
     刚好是选中态想要的效果(深色模式选中要亮, 浅色模式选中要深), 不用再单独判断主题。 */
  background: var(--hsim-accent-text);
  border-color: var(--hsim-accent-text);
}
.hsim-check:disabled { opacity: 0.4; cursor: default; }
.hsim-tpl-check-row:hover { background: rgba(var(--hsim-accent-rgb),0.08); border-radius: 8px; }
</style>
`;
