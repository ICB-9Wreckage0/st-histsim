// 两种固定格式: 史实包、审稿结果。纯函数, 不碰酒馆; 同一份代码也用来在存文件前检查。
// 改了栏目就要升版本号, 并在 upgrade 里保证旧版本还能读。
export const FORMAT_VERSION = { facts: 1, review: 2 };

export const LEVELS = { certain: '确定', likely: '较可信', disputed: '说法不一', unknown: '未找到' };
export const SEVERITY = { confirmed: '确定错', likely: '很可能错', pending: '待确认' };
export const CATEGORY = { date: '日期', history: '史实', continuity: '前后矛盾', knowledge: '谁知道什么', version: '版本和进度', quotation: '原文和转述', character: '像不像本人' };
export const CHECK = { checked: '已查', partial: '查了一部分', unchecked: '没查', not_applicable: '用不上' };
export const EVIDENCE = { chat: '前文', file: '资料', web: '网页', setting: '你的设定' };

const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const str = (x) => typeof x === 'string';
const full = (x) => str(x) && !!x.trim();
const floorNo = (x) => Number.isInteger(x) && x >= 0;
const link = (x) => str(x) && /^https?:\/\/[^\s]+$/.test(x);
/** 只认真实存在的 YYYY-MM-DD */
export function isDay(x) {
  if (!str(x) || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return false;
  const t = new Date(`${x}T00:00:00Z`);
  return !isNaN(t) && t.toISOString().slice(0, 10) === x;
}

/** 栏目不能少, 也不能多: 多出来的多半是写错了名字 */
function fields(o, need, at, err) {
  if (!isObj(o)) { err.push(`${at} 应该是一组栏目`); return false; }
  for (const k of need) if (!(k in o)) err.push(`${at} 缺少 ${k}`);
  for (const k of Object.keys(o)) if (!need.includes(k)) err.push(`${at} 多了不认识的 ${k}`);
  return true;
}
const oneOf = (v, map, at, err) => { if (!str(v) || !Object.hasOwn(map, v)) err.push(`${at} 只能是 ${Object.keys(map).join('、')}，现在是 ${JSON.stringify(v)}`); };
const texts = (v, at, err) => { if (!Array.isArray(v) || v.some(x => !full(x))) err.push(`${at} 应该是一列文字`); };

function facts(j, err) {
  fields(j, ['app', 'type', 'version', 'updated', 'facts'], '史实包', err);
  if (!isDay(j.updated)) err.push('updated 应该是 YYYY-MM-DD');
  if (!Array.isArray(j.facts)) { err.push('facts 应该是一列'); return; }
  j.facts.forEach((f, i) => {
    const at = `第 ${i + 1} 条${isObj(f) && full(f.who) ? `（${f.who}）` : ''}`;
    if (!fields(f, ['who', 'from', 'to', 'place', 'event', 'level', 'sources'], at, err)) return;
    if (!full(f.who)) err.push(`${at} who 不能空`);
    for (const k of ['from', 'to']) if (!isDay(f[k])) err.push(`${at} ${k} 应该是 YYYY-MM-DD，现在是 ${JSON.stringify(f[k])}`);
    if (isDay(f.from) && isDay(f.to) && f.from > f.to) err.push(`${at} 开始日期比结束日期晚`);
    if (!full(f.place)) err.push(`${at} place 不能空，没查到写“未找到”`);
    if (!full(f.event)) err.push(`${at} event 不能空，没查到写“未找到”`);
    oneOf(f.level, LEVELS, `${at} level`, err);
    if (!Array.isArray(f.sources)) { err.push(`${at} sources 应该是一列`); return; }
    f.sources.forEach((s, n) => {
      const a = `${at} 的出处 ${n + 1}`;
      if (!fields(s, ['title', 'url'], a, err)) return;
      if (!full(s.title)) err.push(`${a} title 不能空`);
      if (!link(s.url)) err.push(`${a} url 不是完整的网址`);
    });
    if (f.level !== 'unknown' && !f.sources.length) err.push(`${at} 没有出处，level 只能写 unknown`);
    if (f.level === 'unknown' && f.place !== '未找到') err.push(`${at} level 是 unknown，place 就要写“未找到”`);
    if (f.level === 'disputed' && f.sources.length < 2) err.push(`${at} 说法不一，至少要有两个出处`);
  });
}

function review(j, err) {
  fields(j, ['app', 'type', 'version', 'status', 'target', 'issues', 'checks', 'limits'], '审稿结果', err);
  oneOf(j.status, { completed: 1, partial: 1, failed: 1 }, 'status', err);
  if (fields(j.target, ['title', 'floor', 'date'], 'target', err)) {
    if (!full(j.target.title)) err.push('target.title 不能空');
    if (j.target.floor !== null && !floorNo(j.target.floor)) err.push('target.floor 应该是楼层号，不是某一楼就写 null');
    if (j.target.date !== null && !isDay(j.target.date)) err.push('target.date 应该是 YYYY-MM-DD，看不出来就写 null');
  }
  if (fields(j.checks, Object.keys(CATEGORY), 'checks', err)) {
    for (const k of Object.keys(CATEGORY)) if (k in j.checks) oneOf(j.checks[k], CHECK, `checks.${k}`, err);
    const missed = Object.keys(CATEGORY).filter(k => ['partial', 'unchecked'].includes(j.checks[k]));
    if (j.status === 'completed' && missed.length) err.push(`还有没查完的（${missed.join('、')}），status 不能写 completed`);
    if (j.status === 'partial' && !missed.length) err.push('每项都查完了，status 应该写 completed');
  }
  texts(j.limits, 'limits', err);
  if (j.status !== 'completed' && Array.isArray(j.limits) && !j.limits.length) err.push('没查完时，limits 要写明原因');
  if (!Array.isArray(j.issues)) { err.push('issues 应该是一列，没有错误就写 []'); return; }
  j.issues.forEach((x, i) => {
    const at = `第 ${i + 1} 条意见`;
    if (!fields(x, ['severity', 'category', 'title', 'reason', 'evidence', 'patches', 'affected'], at, err)) return;
    oneOf(x.severity, SEVERITY, `${at} severity`, err);
    oneOf(x.category, CATEGORY, `${at} category`, err);
    for (const k of ['title', 'reason']) if (!full(x[k])) err.push(`${at} ${k} 不能空`);
    if (!Array.isArray(x.patches) || !x.patches.length) err.push(`${at} patches 至少要有一处原文`);
    else x.patches.forEach((p, n) => {
      const a = `${at} 的第 ${n + 1} 处`;
      if (!fields(p, ['floor', 'original', 'replacement'], a, err)) return;
      if (p.floor !== null && !floorNo(p.floor)) err.push(`${a} floor 应该是楼层号，不在楼层里就写 null`);
      if (!full(p.original)) err.push(`${a} original 不能空`);
      if (p.replacement !== null && !str(p.replacement)) err.push(`${a} replacement 应该是文字，没有改法就写 null`);
      if (full(p.original) && p.replacement === p.original) err.push(`${a} 改前改后一样`);
    });
    if (!Array.isArray(x.affected) || x.affected.some(n => !floorNo(n))) err.push(`${at} affected 应该是一列楼层号`);
    if (!Array.isArray(x.evidence)) { err.push(`${at} evidence 应该是一列`); return; }
    x.evidence.forEach((e, n) => {
      const a = `${at} 的证据 ${n + 1}`;
      if (!fields(e, ['type', 'floor', 'where', 'quote'], a, err)) return;
      oneOf(e.type, EVIDENCE, `${a} type`, err);
      if (!full(e.quote)) err.push(`${a} quote 不能空`);
      if (e.type === 'chat' ? !floorNo(e.floor) : e.floor !== null) err.push(`${a} ${e.type === 'chat' ? '要写楼层号' : '不是前文，floor 写 null'}`);
      if (e.type === 'web' && !link(e.where)) err.push(`${a} where 要写完整网址`);
      if (e.type === 'file' && !full(e.where)) err.push(`${a} where 要写文件名`);
      if (e.type === 'chat' && e.where !== null) err.push(`${a} 是前文，where 写 null`);
      if (e.type === 'setting' && e.where !== null) err.push(`${a} 是设定，where 写 null`);
    });
    if (x.severity !== 'pending' && !x.evidence.length) err.push(`${at} 没有证据，只能写 pending`);
    if (x.category === 'history' && x.severity !== 'pending' && !x.evidence.some(e => isObj(e) && e.type === 'web')) err.push(`${at} 说史实有错，要有网页出处`);
  });
}

/** 旧版本换成现在的写法。认不出来的原样返回, 交给检查去报错 */
export function upgrade(j) {
  if (!isObj(j) || j.type !== 'review' || j.version !== 1 || !Array.isArray(j.issues)) return j;
  const floor = isObj(j.target) ? j.target.floor ?? null : null;
  return Object.assign({}, j, { version: 2, issues: j.issues.map(x => {
    if (!isObj(x)) return x;
    const { original, replacement, ...rest } = x;
    return Object.assign(rest, { patches: [{ floor, original, replacement }] });
  }) });
}
/** 检查一份内容。返回问题列表, 空的就是合格 */
export function checkFormat(j, want) {
  if (!isObj(j) || j.app !== 'histsim') return ['不是历史模拟器的文件（app 应该是 histsim）'];
  if (want && j.type !== want) return [`类型不对：要 ${want}，现在是 ${JSON.stringify(j.type)}`];
  if (!['facts', 'review'].includes(j.type)) return [`不认识的类型 ${JSON.stringify(j.type)}`];
  const now = FORMAT_VERSION[j.type];
  if (j.version !== now) return [`格式版本是 ${JSON.stringify(j.version)}，这里只认 ${now}${j.version > now ? '，请更新插件' : ''}`];
  const err = [];
  (j.type === 'facts' ? facts : review)(j, err);
  return err;
}
/** 读文字并检查。去掉开头的 BOM 和 AI 爱加的 ``` 外框, 别的一概不猜 */
export function parseFormat(text, want) {
  const t = String(text).replace(/^\uFEFF/, '').trim().replace(/^```(?:json)?\s*\n([\s\S]*?)\n```$/, '$1');
  let json;
  try { json = upgrade(JSON.parse(t)); } catch (e) { return { json: null, errors: ['不是有效的 JSON，可能没写完'] }; }
  return { json, errors: checkFormat(json, want) };
}
const flat = (s) => String(s || '').replace(/[\s*_]+/g, '').replace(/[“”„«»「」『』"]/g, '"').replace(/[‘’']/g, "'");
/** 这句话在原文里出现几次 */
export function countQuote(text, quote) {
  const t = flat(text), q = flat(quote);
  return q ? t.split(q).length - 1 : 0;
}
/** 引的那句话在不在原文里。省略号隔开的几段都要找得到 */
export function hasQuote(text, quote) {
  const t = flat(text), parts = String(quote || '').split(/……|…|\.{3,}/).map(flat).filter(Boolean);
  return parts.length > 0 && parts.every(p => t.includes(p));
}
