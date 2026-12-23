import { refreshInjection } from './inject.js';
import { bindFolderBar, findFile, readText } from './library.js';
import { closeSidePanel, showSidePanel, updatePersonaBadge } from './panel.js';
import { cleanLeftovers, decideProposal, exportPersonas, findPersona, getPersonas, importPersonas, isEffective, knowledgeOf, LEVEL_LABEL, newId, ownerOf, personaLeftovers, savePersonas, setKnowledge } from './personas.js';
import { getData, saveData } from './storage.js';
import { ctx } from './tavern.js';
import { normalizeDateText } from './time.js';
import { escapeHtml } from './util.js';

const attr = (s) => escapeHtml(s).replace(/"/g, '&quot;');
const ghost = 'background:rgba(var(--hsim-accent-rgb),0.15); color:var(--hsim-panel-text); box-shadow:none;';
const card = 'padding:8px 10px; margin-bottom:6px; border-radius:12px; background:rgba(var(--hsim-accent-rgb),0.07);';
const small = 'padding:4px 12px; margin:0; width:auto; font-size:0.82em;';

const PERSONA_FILE = '马甲.json';
const signature = (t) => { let h = 0; for (const c of t) h = (h * 31 + c.codePointAt(0)) | 0; return `${t.length}:${h}`; };

async function commit(data) {
  await saveData(data);
  await refreshInjection(data);
  updatePersonaBadge(data);
}

export async function openPersonaPanel(picking = false) {
  const personas = await getPersonas(), data = await getData();
  const pending = (data.knowPending || []).filter(x => personas.some(p => p.id === x.pid));
  const left = personaLeftovers(data, personas);
  const file = await findFile(PERSONA_FILE);
  const fileText = file ? await readText(file).catch(() => '') : '';
  const fresh = fileText && signature(fileText) !== data.personaFile; // 文件比上次读的新
  const chips = (p, lv, color) => {
    const k = knowledgeOf(data, p.id).filter(e => e.level === lv);
    if (!k.length) return '';
    return `<div style="font-size:0.82em; margin-top:3px;"><span style="color:${color};">${LEVEL_LABEL[lv]}</span>：${k.map(e => escapeHtml(e.who) + (isEffective(e, data.currentDate) ? '' : `<span style="opacity:0.6;">（${escapeHtml(e.date)} 起）</span>`)).join('、')}</div>`;
  };
  const $info = showSidePanel(`
    <div class="hsim-panel hsim-scroll" style="max-height:60vh;">
      <h3>马甲 · ${personas.length}</h3>
      <div style="font-size:0.8em; opacity:0.75; margin-bottom:10px;">没写在“知道”里的人，都只认识署名。AI 发现有人识破时，会先放到这里等你确认。</div>
      ${fresh ? `<div style="${card}"><div style="font-size:0.85em;">资料文件夹里有 ${PERSONA_FILE}，这个聊天还没读过${data.personaFile ? '最新的内容' : ''}。</div><button type="button" id="hsim_ps_folder" class="hsim-btn" style="${small} margin-top:6px;">读取</button></div>` : ''}
      ${pending.map(x => {
    const p = personas.find(q => q.id === x.pid);
    return `<div class="hsim-know-pending" data-id="${attr(x.id)}" style="${card} border:1px solid #fbbf24;">
        <div><b>${escapeHtml(x.who)}</b> ${x.level === 'know' ? '知道了' : '开始怀疑'} <b>${escapeHtml(p.name)}</b> 就是${escapeHtml(ownerOf(p))}？</div>
        <div style="font-size:0.82em; opacity:0.8; margin:4px 0 8px;">${x.evidence ? `“${escapeHtml(x.evidence)}”` : 'AI 没有给出依据'}　第 ${x.floor} 楼${x.quoted ? '' : '<br><span style="color:#d97706;">这句话在正文里没找到，可能是 AI 编的</span>'}</div>
        <div style="display:flex; gap:8px;"><button type="button" class="hsim-btn" data-do="yes" style="${small}">确认</button>
        <button type="button" class="hsim-btn" data-do="no" style="${small} ${ghost}">不算</button></div>
      </div>`;
  }).join('')}
      ${left.figures.length || left.aliases.length ? `<div style="${card}"><div style="font-size:0.85em;">${left.figures.length ? `人物列表里的「${left.figures.map(escapeHtml).join('、')}」其实是马甲。` : ''}${left.aliases.length ? `「${left.aliases.map(escapeHtml).join('、')}」的别名里混进了马甲。` : ''}</div>
        <button type="button" id="hsim_ps_clean" class="hsim-btn" style="${small} margin-top:6px; ${ghost}">从人物记录里移除</button></div>` : ''}
      ${personas.map(p => `<div class="hsim-persona" data-id="${attr(p.id)}" style="${card} cursor:pointer;">
        <div style="display:flex; gap:8px;"><b style="flex:1;">${escapeHtml(p.name)}</b><span style="font-size:0.8em; opacity:0.7;">${escapeHtml(p.code || '')}</span></div>
        <div style="font-size:0.8em; opacity:0.7;">${escapeHtml(ownerOf(p) || '？')}${p.field ? ' · ' + escapeHtml(p.field) : ''}</div>
        ${chips(p, 'know', '#22c55e')}${chips(p, 'suspect', '#f59e0b')}
      </div>`).join('') || '<div style="opacity:0.6; padding:8px 0;">还没有马甲。可以一个个添加，也可以导入文件。</div>'}
      ${!file ? `<div style="${card}"><div style="font-size:0.85em;">${picking ? `刚选的文件夹里没有找到 ${PERSONA_FILE}。它要直接放在那个文件夹里，或者在它的下一层。` : `没有找到 ${PERSONA_FILE}。选它所在的文件夹（或上一层），以后文件改了就能在这里一键读取。`}</div><button type="button" id="hsim_fd_pick" class="hsim-btn" style="${small} margin-top:6px; ${ghost}">📁 选文件夹</button><input type="file" id="hsim_fd_files" webkitdirectory multiple style="display:none;"></div>` : ''}
      <div style="display:flex; gap:8px; margin-top:10px;">
        <button type="button" id="hsim_ps_add" class="hsim-btn" style="flex:1; margin-top:0;">＋ 新马甲</button>
        <button type="button" id="hsim_ps_import" class="hsim-btn" style="flex:1; margin-top:0; ${ghost}">导入</button>
        ${personas.length ? `<button type="button" id="hsim_ps_export" class="hsim-btn" style="flex:1; margin-top:0; ${ghost}">导出</button>` : ''}
        <input type="file" id="hsim_ps_file" accept=".json" style="display:none;">
      </div>
      <button type="button" id="hsim_ps_close" class="hsim-btn" style="${ghost}">✕ 关闭</button>
    </div>`, 'personas');
  $info.off('.hsimPersona');
  bindFolderBar($info, 'personas', () => openPersonaPanel(true));
  const on = (ev, sel, fn) => $info.on(`${ev}.hsimPersona`, sel, async (e) => { try { await fn(e); } catch (err) { toastr.error(err.message); } });
  on('click', '#hsim_ps_close', () => closeSidePanel());
  on('click', '#hsim_ps_add', () => openPersonaEditor(null));
  on('click', '.hsim-persona', (e) => openPersonaEditor(personas.find(p => p.id === $(e.currentTarget).attr('data-id'))));
  on('click', '.hsim-know-pending [data-do]', async (e) => {
    const d = await getData();
    await decideProposal(d, $(e.currentTarget).closest('.hsim-know-pending').attr('data-id'), $(e.currentTarget).attr('data-do') === 'yes');
    await commit(d);
    openPersonaPanel();
  });
  on('click', '#hsim_ps_clean', async () => {
    const d = await getData();
    cleanLeftovers(d, personas);
    await commit(d);
    toastr.success('已移除');
    openPersonaPanel();
  });
  const load = async (text) => {
    let json;
    try { json = JSON.parse(text.replace(/^\uFEFF/, '')); } catch (err) { throw new Error('文件读不出来，不是有效的 JSON'); }
    const d = await getData();
    const r = importPersonas(json, await getPersonas(), d);
    d.personaFile = signature(text);
    await savePersonas(r.list);
    await commit(d);
    toastr.success(`新增 ${r.added} 个马甲，更新 ${r.updated} 个，补上 ${r.known} 条知情记录`);
    openPersonaPanel();
  };
  on('click', '#hsim_ps_folder', () => load(fileText));
  on('click', '#hsim_ps_import', () => { $info.find('#hsim_ps_file').trigger('click'); });
  on('change', '#hsim_ps_file', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) await load((await file.text()).trim());
  });
  on('click', '#hsim_ps_export', async () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(exportPersonas(personas, await getData()), null, 2)], { type: 'application/json' }));
    $('<a>').attr({ href: url, download: 'histsim_personas.json' })[0].click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  });
}

async function openPersonaEditor(p) {
  const cur = p || { id: '', name: '', code: '', owner: ctx().name1 || '', aliases: [], look: '', field: '', address: '' };
  const data = await getData();
  const row = (e) => `<div class="hsim-know-row" style="display:flex; gap:6px; margin-bottom:6px; align-items:center;">
      <input type="text" class="hsim-input kw" aria-label="人物" style="flex:1.2; min-width:0;" placeholder="人物" value="${attr(e.who || '')}">
      <select class="hsim-select kl" aria-label="程度" style="flex:0.9; min-width:0;">${Object.entries(LEVEL_LABEL).map(([k, v]) => `<option value="${k}" ${k === e.level ? 'selected' : ''}>${v}</option>`).join('')}</select>
      <input type="text" class="hsim-input kd" aria-label="从哪天起" style="flex:1; min-width:0;" placeholder="从哪天起" value="${attr(e.date || '')}">
      <button type="button" class="hsim-btn kx" aria-label="移除" style="${small} padding:4px 9px; ${ghost}">✕</button>
      <input type="hidden" class="ks" value="${attr(e.source || '')}"><input type="hidden" class="ko" value="${attr(e.who || '')}">
    </div>`;
  const field = (id, label, val, ph = '') => `<div style="margin-bottom:8px;"><label for="${id}" style="display:block; font-size:0.82em; opacity:0.75; margin-bottom:3px;">${label}</label><input type="text" id="${id}" class="hsim-input" style="width:100%;" value="${attr(val || '')}" placeholder="${attr(ph)}"></div>`;
  const known = cur.id ? knowledgeOf(data, cur.id) : [];
  const $info = showSidePanel(`
    <div class="hsim-panel hsim-scroll" data-keep-open style="max-height:60vh;">
      <h3>${cur.id ? '编辑马甲' : '新马甲'}</h3>
      ${field('hsim_pe_name', '署名', cur.name)}
      ${field('hsim_pe_alias', '其他写法', (cur.aliases || []).join('、'), '译名、简称，用顿号隔开')}
      ${field('hsim_pe_code', '缩写', cur.code, '书信、文章的文件名里用的缩写，如 XX')}
      ${field('hsim_pe_owner', '背后是谁', cur.owner)}
      ${field('hsim_pe_field', '写什么', cur.field, '只给你自己看，不发给 AI')}
      ${field('hsim_pe_look', '易容后的样子', cur.look)}
      ${field('hsim_pe_addr', '收信地址', cur.address)}
      <div style="font-size:0.82em; opacity:0.75; margin:12px 0 6px;">谁起疑、谁知道（不在这里的人都只认识署名）</div>
      <div id="hsim_pe_know">${known.map(row).join('')}</div>
      <button type="button" id="hsim_pe_addknow" class="hsim-btn" style="${small} ${ghost}">＋ 加一个人</button>
      <div style="display:flex; gap:8px; margin-top:14px;">
        <button type="button" id="hsim_pe_save" class="hsim-btn" style="flex:1; margin-top:0;">💾 保存</button>
        ${cur.id ? '<button type="button" id="hsim_pe_del" class="hsim-btn" style="flex:1; margin-top:0; background:linear-gradient(135deg,#ef4444,#b91c1c);">删除</button>' : ''}
        <button type="button" id="hsim_pe_back" class="hsim-btn" style="flex:1; margin-top:0; ${ghost}">返回</button>
      </div>
    </div>`, 'personas');
  $info.off('.hsimPersona');
  const on = (ev, sel, fn) => $info.on(`${ev}.hsimPersona`, sel, async (e) => { try { await fn(e); } catch (err) { toastr.error(err.message); } });
  const v = (id) => String($info.find('#' + id).val() || '').trim();
  on('click', '#hsim_pe_back', () => openPersonaPanel());
  on('click', '#hsim_pe_addknow', () => { $info.find('#hsim_pe_know').append(row({ level: 'know', date: data.currentDate || '' })); });
  on('click', '.kx', (e) => { $(e.currentTarget).closest('.hsim-know-row').remove(); });
  on('click', '#hsim_pe_save', async () => {
    const name = v('hsim_pe_name'), owner = v('hsim_pe_owner');
    if (!name || !owner) { toastr.warning('署名和“背后是谁”都要填'); return; }
    const list = await getPersonas();
    const next = { id: cur.id || newId(), name, owner, code: v('hsim_pe_code'), aliases: v('hsim_pe_alias').split(/[、,，;；]/).map(x => x.trim()).filter(Boolean), field: v('hsim_pe_field'), look: v('hsim_pe_look'), address: v('hsim_pe_addr') };
    const others = list.filter(q => q.id !== next.id);
    const clash = [name, ...next.aliases, next.code].map(n => n && findPersona(others, n)).find(Boolean);
    if (clash) { toastr.warning(`和「${clash.name}」的名字重复了`); return; }
    const rows = [];
    for (const el of $info.find('.hsim-know-row').toArray()) {
      const $r = $(el), who = String($r.find('.kw').val() || '').trim(), raw = String($r.find('.kd').val() || '').trim();
      if (!who) continue;
      const date = normalizeDateText(raw);
      if (raw && !date) { toastr.warning(`认不出「${raw}」，请写成 1889-08-27`); return; }
      rows.push({ who, was: String($r.find('.ko').val() || ''), level: $r.find('.kl').val(), date, source: String($r.find('.ks').val() || '') });
    }
    const d = await getData();
    for (const e of knowledgeOf(d, next.id)) if (!rows.some(r => r.who === e.who)) setKnowledge(d, e.who, next.id, null);
    for (const r of rows) {
      const old = d.know && d.know[r.who] && d.know[r.who][next.id];
      // 你改过的条目不再跟着某一楼走, 重刷时不会被撤掉
      if (!old || old.level !== r.level || (old.date || '') !== r.date) {
        if (old) setKnowledge(d, r.who, next.id, null);
        setKnowledge(d, r.who, next.id, { level: r.level, date: r.date, source: r.source || '手动填写' });
      }
      d.knowPending = (d.knowPending || []).filter(x => !(x.who === r.who && x.pid === next.id && (r.level === 'know' || x.level === r.level)));
    }
    const i = list.findIndex(q => q.id === next.id);
    if (i >= 0) list[i] = next; else list.push(next);
    await savePersonas(list);
    await commit(d);
    toastr.success('马甲已保存');
    openPersonaPanel();
  });
  let armed = false;
  on('click', '#hsim_pe_del', async (e) => {
    if (!armed) { armed = true; $(e.currentTarget).text('再点一次删除'); return; }
    await savePersonas((await getPersonas()).filter(q => q.id !== cur.id));
    const d = await getData();
    for (const k of knowledgeOf(d, cur.id)) setKnowledge(d, k.who, cur.id, null);
    d.knowPending = (d.knowPending || []).filter(x => x.pid !== cur.id);
    await commit(d);
    toastr.success('已删除');
    openPersonaPanel();
  });
}
