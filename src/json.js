export function sanitizeJsonString(s) {
  let out = '';
  let inStr = false;
  let escaped = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inStr) {
      if (escaped) { out += ch; escaped = false; continue; }
      if (ch === '\\') { out += ch; escaped = true; continue; }
      if (ch === '"') { out += ch; inStr = false; continue; }
      if (ch === '\n') { out += '\\n'; continue; }
      if (ch === '\r') { out += '\\r'; continue; }
      if (ch === '\t') { out += '\\t'; continue; }
      out += ch;
    } else {
      if (ch === '"') { inStr = true; out += ch; continue; }
      out += ch;
    }
  }
  return out;
}

export function scanObjects(t, startIdx) {
  const results = [];
  let depth = 0, objStart = -1, inStr = false, escaped = false;
  for (let i = startIdx; i < t.length; i++) {
    const ch = t[i];
    if (inStr) {
      if (escaped) { escaped = false; continue; }
      if (ch === '\\') { escaped = true; continue; }
      if (ch === '"') { inStr = false; }
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (ch === '{') { if (depth === 0) objStart = i; depth++; }
    else if (ch === '}') {
      depth--;
      if (depth === 0 && objStart >= 0) {
        try { results.push(JSON.parse(t.slice(objStart, i + 1))); } catch (e) {}
        objStart = -1;
      }
    }
  }
  return results;
}

export function extractArrayField(t, key, validate) {
  const k = t.indexOf(`"${key}"`);
  if (k < 0) return [];
  const arrIdx = t.indexOf('[', k);
  if (arrIdx < 0) return [];
  return scanObjects(t, arrIdx + 1).filter(validate);
}

export function parseStateJson(text) {
  let t = String(text || '').trim();
  t = t.replace(/```json/gi, '').replace(/```/g, '');
  if (!t.includes('"current_date"') && !t.includes('"figures"')) t = '{"current_date":"","figures":[' + t;
  t = sanitizeJsonString(t);
  try {
    const obj = JSON.parse(t);
    if (Array.isArray(obj.figures)) {
      return {
        current_date: typeof obj.current_date === 'string' ? obj.current_date.trim() : '',
        figures: obj.figures,
        know_changes: Array.isArray(obj.know_changes) ? obj.know_changes : [],
      };
    }
  } catch (e) { /* 落到鲁棒提取 */ }
  const figures = extractArrayField(t, 'figures', o => o && o.name);
  const dateMatch = t.match(/"current_date"\s*:\s*"([^"]*)"/);
  const know_changes = extractArrayField(t, 'know_changes', o => o && o.who);
  if (figures.length || know_changes.length) {
    return { current_date: dateMatch ? dateMatch[1] : '', figures, know_changes };
  }
  throw new Error('状态JSON解析失败(可能被截断), 原话: ' + String(text).slice(0, 150));
}
