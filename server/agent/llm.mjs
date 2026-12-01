/**
 * 墨馆 v2 · 墨侍 LLM HTTP 适配（server/agent/llm.mjs）
 * ===========================================================================
 * 只负责 HTTP：OpenAI 兼容的 POST {baseUrl}/chat/completions。
 * 不做任何安全判断（危机/sanitize 在 service.mjs，业务层负责）；不落库、不打日志内容。
 * 约束：零 npm 依赖、Node ≥22 原生 fetch；具名导出；无 default / 无动态 import。
 */

export var DEFAULT_LLM_TIMEOUT_MS = 20000;
export var DEFAULT_MAX_TOKENS = 220;
export var DEFAULT_TEMPERATURE = 0.6;

export class AgentLlmError extends Error {
  constructor(code, message){
    super(message || code);
    this.name = 'AgentLlmError';
    this.code = code || 'llm_error';
  }
}

function clampNumber(value, min, max, fallback){
  var n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  if (n < min) return min;
  if (n > max) return max;
  return n;
}

export function normalizeBaseUrl(baseUrl){
  if (typeof baseUrl !== 'string') return '';
  var url = baseUrl.trim().replace(/\/+$/, '');
  if (!url) return '';
  if (!/^https?:\/\/[^\s]+$/i.test(url)) return '';
  return url;
}

/* Ollama 原生端点（可选 LLM_API_STYLE=ollama 时使用）：
 * OpenAI 兼容的 /v1/chat/completions 对 qwen3.5:9b 无法关闭 thinking（token 全进 reasoning，
 * content 为空）；原生 /api/chat 支持 think:false，CPU 上约 3.5s 一条短回复。 */
export function ollamaChatUrl(baseUrl){
  var base = normalizeBaseUrl(baseUrl);
  if (!base) return '';
  base = base.replace(/\/v1$/i, '');
  if (/\/api\/chat$/i.test(base)) return base;
  return base + '/api/chat';
}

export function chatCompletionsUrl(baseUrl){
  var base = normalizeBaseUrl(baseUrl);
  if (!base) return '';
  if (/\/chat\/completions$/i.test(base)) return base;
  return base + '/chat/completions';
}

export function buildRequestHeaders(apiKey){
  var headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
  if (typeof apiKey === 'string' && apiKey.trim()) headers.Authorization = 'Bearer ' + apiKey.trim();
  return headers;
}

/* 只接受 OpenAI 兼容的 choices[0].message.content；不猜别的格式 */
export function extractCompletionContent(data){
  var choice = data && Array.isArray(data.choices) ? data.choices[0] : null;
  var message = choice && choice.message ? choice.message : null;
  var content = message && typeof message.content === 'string' ? message.content : '';
  return content.trim();
}

/**
 * 调一次 OpenAI 兼容 /chat/completions。
 * @param {{baseUrl:string, apiKey?:string, model:string, messages:Array,
 *          timeoutMs?:number, maxTokens?:number, temperature?:number,
 *          fetchImpl?:Function}} options
 * @returns {Promise<{content:string, model:string, usage:object|null}>}
 * @throws {AgentLlmError} code: invalid_config | invalid_messages | timeout | network |
 *                               http_<status> | bad_json | empty_content
 */
export async function chatCompletion(options){
  var opts = options && typeof options === 'object' ? options : {};
  var url = chatCompletionsUrl(opts.baseUrl);
  if (!url) throw new AgentLlmError('invalid_config', 'LLM_BASE_URL 不是合法的 http(s) 地址');
  var model = typeof opts.model === 'string' ? opts.model.trim() : '';
  if (!model) throw new AgentLlmError('invalid_config', 'LLM_MODEL 为空');
  var messages = Array.isArray(opts.messages) ? opts.messages : [];
  if (!messages.length) throw new AgentLlmError('invalid_messages', 'messages 为空');

  var fetchImpl = typeof opts.fetchImpl === 'function'
    ? opts.fetchImpl
    : (typeof fetch === 'function' ? fetch : null);
  if (!fetchImpl) throw new AgentLlmError('network', '当前运行环境没有 fetch');

  var timeoutMs = clampNumber(opts.timeoutMs, 1000, 120000, DEFAULT_LLM_TIMEOUT_MS);
  var controller = typeof AbortController === 'function' ? new AbortController() : null;
  var timer = controller ? setTimeout(function(){ try { controller.abort(); } catch (err) { /* ignore */ } }, timeoutMs) : null;

  var body = {
    model: model,
    messages: messages,
    temperature: clampNumber(opts.temperature, 0, 1.5, DEFAULT_TEMPERATURE),
    max_tokens: Math.round(clampNumber(opts.maxTokens, 32, 2048, DEFAULT_MAX_TOKENS)),
    stream: false
  };
  /* 可选：Ollama/Qwen 思考模型的 think 开关（LLM_THINK=off 时由 service 传入 false）
     非思考模型/其他 OpenAI 兼容服务通常忽略未知字段；不传则保持默认行为。 */
  if (typeof opts.think === 'boolean') body.think = opts.think;
  var init = { method: 'POST', headers: buildRequestHeaders(opts.apiKey), body: JSON.stringify(body) };
  if (controller) init.signal = controller.signal;

  var timeoutFallback = null;
  var request = Promise.resolve().then(function(){ return fetchImpl(url, init); });
  if (!controller){
    var timeoutErr = new AgentLlmError('timeout', 'LLM 超时');
    timeoutFallback = new Promise(function(resolve, reject){ setTimeout(function(){ reject(timeoutErr); }, timeoutMs); });
    request = Promise.race([request, timeoutFallback]);
  }

  var res;
  try {
    res = await request;
  } catch (err) {
    if (err && err.name === 'AbortError') throw new AgentLlmError('timeout', 'LLM 超时');
    if (err instanceof AgentLlmError) throw err;
    throw new AgentLlmError('network', 'LLM 网络错误：' + String(err && err.message || err).slice(0, 120));
  } finally {
    if (timer) clearTimeout(timer);
  }

  if (!res || typeof res !== 'object') throw new AgentLlmError('network', 'LLM 响应为空');
  if (res.ok === false || (typeof res.status === 'number' && (res.status < 200 || res.status >= 300))){
    throw new AgentLlmError('http_' + res.status, 'LLM HTTP ' + res.status);
  }

  var data;
  try {
    data = typeof res.json === 'function' ? await res.json() : res;
  } catch (err) {
    throw new AgentLlmError('bad_json', 'LLM 返回不是合法 JSON');
  }
  var content = extractCompletionContent(data);
  if (!content) throw new AgentLlmError('empty_content', 'LLM 返回空内容');
  return {
    content: content,
    model: data && typeof data.model === 'string' ? data.model : model,
    usage: data && data.usage ? data.usage : null
  };
}
/**
 * 调 Ollama 原生 /api/chat（think:false）。错误码与 chatCompletion 一致。
 * 为什么需要它：Ollama 的 OpenAI 兼容端点（0.40.19）对 qwen3.5:9b 忽略 think:false，
 * token 全进 reasoning、content 为空；原生端点支持 think:false（CPU 上约 3.5s 一条短回复）。
 * 仅当 LLM_API_STYLE=ollama 时使用；默认仍走 OpenAI 兼容 /chat/completions。
 * @param {{baseUrl:string, model:string, messages:Array, timeoutMs?:number,
 *          maxTokens?:number, temperature?:number, think?:boolean, fetchImpl?:Function}} options
 * @returns {Promise<{content:string, model:string, usage:object|null}>}
 */
export async function ollamaChat(options){
  var opts = options && typeof options === 'object' ? options : {};
  var url = ollamaChatUrl(opts.baseUrl);
  if (!url) throw new AgentLlmError('invalid_config', 'LLM_BASE_URL 不是合法的 http(s) 地址');
  var model = typeof opts.model === 'string' ? opts.model.trim() : '';
  if (!model) throw new AgentLlmError('invalid_config', 'LLM_MODEL 为空');
  var messages = Array.isArray(opts.messages) ? opts.messages : [];
  if (!messages.length) throw new AgentLlmError('invalid_messages', 'messages 为空');
  var fetchImpl = typeof opts.fetchImpl === 'function' ? opts.fetchImpl : (typeof fetch === 'function' ? fetch : null);
  if (!fetchImpl) throw new AgentLlmError('network', '当前运行环境没有 fetch');

  var timeoutMs = clampNumber(opts.timeoutMs, 1000, 120000, DEFAULT_LLM_TIMEOUT_MS);
  var controller = typeof AbortController === 'function' ? new AbortController() : null;
  var timer = controller ? setTimeout(function(){ try { controller.abort(); } catch (err) { /* ignore */ } }, timeoutMs) : null;
  var body = {
    model: model,
    messages: messages,
    stream: false,
    think: opts.think === true,
    options: {
      temperature: clampNumber(opts.temperature, 0, 1.5, DEFAULT_TEMPERATURE),
      num_predict: Math.round(clampNumber(opts.maxTokens, 32, 2048, DEFAULT_MAX_TOKENS))
    }
  };
  var init = { method: 'POST', headers: buildRequestHeaders(''), body: JSON.stringify(body) };
  if (controller) init.signal = controller.signal;

  var res;
  try { res = await fetchImpl(url, init); }
  catch (err) {
    if (err && err.name === 'AbortError') throw new AgentLlmError('timeout', 'LLM 超时');
    throw new AgentLlmError('network', 'LLM 网络错误：' + String(err && err.message || err).slice(0, 120));
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (!res || typeof res !== 'object') throw new AgentLlmError('network', 'LLM 响应为空');
  if (res.ok === false || (typeof res.status === 'number' && (res.status < 200 || res.status >= 300))){
    throw new AgentLlmError('http_' + res.status, 'LLM HTTP ' + res.status);
  }
  var data;
  try { data = typeof res.json === 'function' ? await res.json() : res; }
  catch (err) { throw new AgentLlmError('bad_json', 'LLM 返回不是合法 JSON'); }
  var message = data && data.message ? data.message : null;
  var content = message && typeof message.content === 'string' ? message.content.trim() : '';
  if (!content) throw new AgentLlmError('empty_content', 'LLM 返回空内容');
  return {
    content: content,
    model: data && typeof data.model === 'string' ? data.model : model,
    usage: data ? {
      prompt_tokens: data.prompt_eval_count || 0,
      completion_tokens: data.eval_count || 0,
      total_tokens: (data.prompt_eval_count || 0) + (data.eval_count || 0)
    } : null
  };
}