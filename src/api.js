import { getSettings } from './storage.js';
import { callTavern } from './tavern.js';

export async function chatComplete(messages) {
  const s = await getSettings();
  if (s.source === 'tavern') return callTavern(messages);
  if (s.source === 'openai') return callOpenAI(messages, s.endpoints.openai, s);
  if (s.source === 'claude') return callClaude(messages, s.endpoints.claude, s);
  if (s.source === 'gemini') return callGemini(messages, s.endpoints.gemini, s);
  throw new Error('未知接口来源: ' + s.source);
}

/** 把接口报错翻成看得懂的话 */
export function explainApiError(label, status, body) {
  const tip = {
    400: '请求格式不被接受, 多半是模型名填错了',
    401: 'API Key 无效。请到接口所属的网站核对或新建一个 Key, 重新填进设置并保存',
    402: '账户余额不足, 需要充值',
    403: '没有权限使用这个接口或模型',
    404: '找不到接口或模型, 请核对 Endpoint 和 Model',
    429: '请求太频繁, 稍等一会儿再试',
  }[status] || (status >= 500 ? '对方服务器出错, 稍后再试' : '');
  return new Error(`${label} ${status}${tip ? '：' + tip : ''}\n${String(body || '').slice(0, 200)}`);
}

export const cleanUrl = (u) => String(u || '').trim().replace(/\/+$/, '').replace(/\/chat\/completions$/, '');

export const cleanKey = (k) => String(k || '').trim().replace(/^Bearer\s+/i, '').replace(/^["']|["']$/g, '').trim();

export async function callOpenAI(messages, ep, s) {
  const base = cleanUrl(ep.url);
  const isDeepSeek = /(^|\.)deepseek\.com/i.test(base.replace(/^https?:\/\//i, '').split('/')[0]);
  const body = { model: String(ep.model || '').trim(), messages, temperature: s.temperature, max_tokens: 4096, stream: false };
  if (isDeepSeek) {
    // DeepSeek 的"续写开头"只在 beta 接口可用, 普通接口去掉最后那条预填; 提取资料也不需要思考模式
    if (messages.length && messages[messages.length - 1].role === 'assistant') body.messages = messages.slice(0, -1);
    body.thinking = { type: 'disabled' };
    body.max_tokens = 8192;
  }
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cleanKey(ep.key)}` },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw explainApiError(isDeepSeek ? 'DeepSeek' : 'OpenAI 兼容接口', res.status, await res.text());
  const j = await res.json();
  return j.choices?.[0]?.message?.content ?? '';
}

export async function callClaude(messages, ep, s) {
  const base = ep.url.replace(/\/+$/, '');
  const system = messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n');
  const msgs = messages.filter(m => m.role !== 'system')
    .map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content }));
  const res = await fetch(`${base}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': ep.key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: ep.model, system, messages: msgs, max_tokens: 4096, temperature: s.temperature }),
  });
  if (!res.ok) throw new Error(`Claude ${res.status}: ${await res.text()}`);
  const j = await res.json();
  return (j.content || []).map(p => p.text || '').join('');
}

export async function callGemini(messages, ep, s) {
  const base = ep.url.replace(/\/+$/, '');
  const system = messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n');
  const contents = messages.filter(m => m.role !== 'system').map(m => ({
    role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }],
  }));
  const body = { contents, generationConfig: { temperature: s.temperature, maxOutputTokens: 4096 } };
  if (system) body.systemInstruction = { parts: [{ text: system }] };
  const url = `${base}/models/${encodeURIComponent(ep.model)}:generateContent?key=${encodeURIComponent(ep.key)}`;
  const res = await fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${await res.text()}`);
  const j = await res.json();
  return (j.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
}

export async function fetchModels(source, ep) {
  const base = ep.url.replace(/\/+$/, '');
  try {
    if (source === 'openai') {
      const r = await fetch(`${cleanUrl(ep.url)}/models`, { headers: { Authorization: `Bearer ${cleanKey(ep.key)}` } });
      if (!r.ok) throw explainApiError('接口', r.status, await r.text());
      const j = await r.json();
      return (j.data || []).map(m => m.id);
    }
    if (source === 'claude') {
      const r = await fetch(`${base}/models`, { headers: { 'x-api-key': ep.key, 'anthropic-version': '2023-06-01' } });
      const j = await r.json();
      return (j.data || []).map(m => m.id);
    }
    if (source === 'gemini') {
      const r = await fetch(`${base}/models?key=${encodeURIComponent(ep.key)}`);
      const j = await r.json();
      return (j.models || []).map(m => (m.name || '').replace(/^models\//, ''));
    }
  } catch (e) {
    toastr.error('拉取模型列表失败: ' + e.message);
  }
  return [];
}
