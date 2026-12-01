/**
 * 墨馆 v2 · 墨侍客户端（js/agent/client.js）
 * ===========================================================================
 * 契约：docs/V2_SPEC.md §5.2
 *   createAgentClient({ mode:'local'|'server', endpoint, storage, ... })
 *   client.send(messages, context) → Promise<{reply, safety:{flag,level,reasons}, mode}>
 *   client.clear(); client.history()
 *
 * 安全与隐私（写死）：
 *   · 危机高风险的输入**本地短路**：两种模式都不发网络，直接回 AGENT.crisisReply；
 *   · server 模式 POST /api/agent/chat，25s 超时；任何失败/非法响应都回退本地脚本并标
 *     mode:'scripted-fallback'（不重试、不排队，避免把用户内容反复发出去）；
 *   · 对话只写 localStorage['ink-museum.agent.v1']（≤40 条），落盘前过 redactPii；
 *   · 服务端不保存对话；请求体只带必要上下文（step/emotion/reportId/item9）。
 */
import { AGENT } from '../../content/agent.js';
import { createAgentReply, sanitizeReply, redactPii, normalizeMessages, detectCrisis } from './engine.js';

export var AGENT_HISTORY_KEY = 'ink-museum.agent.v1';
export var AGENT_HISTORY_LIMIT = 40;
export var AGENT_DEFAULT_ENDPOINT = '/api/agent/chat';
export var AGENT_DEFAULT_TIMEOUT_MS = 25000;

function agentClientResolveStorage(storage){
  if (storage && typeof storage.getItem === 'function' && typeof storage.setItem === 'function') return storage;
  try {
    if (typeof window !== 'undefined' && window.localStorage && typeof window.localStorage.getItem === 'function') return window.localStorage;
  } catch (err) { /* 隐私模式/禁用 localStorage：静默降级为不持久化 */ }
  return null;
}

function agentClientReadHistory(storage){
  if (!storage) return [];
  try {
    var raw = storage.getItem(AGENT_HISTORY_KEY);
    if (!raw) return [];
    var parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    var out = [];
    for (var i = 0; i < parsed.length; i += 1){
      var item = parsed[i];
      if (!item || typeof item !== 'object') continue;
      var role = item.role === 'assistant' ? 'assistant' : (item.role === 'user' ? 'user' : null);
      if (!role) continue;
      var content = typeof item.content === 'string' ? item.content : '';
      if (!content.trim()) continue;
      out.push({ role: role, content: content.slice(0, 500) });
    }
    return out.slice(-AGENT_HISTORY_LIMIT);
  } catch (err) {
    return [];
  }
}

function agentClientWriteHistory(storage, entries){
  if (!storage) return false;
  try {
    var list = Array.isArray(entries) ? entries.slice(-AGENT_HISTORY_LIMIT) : [];
    storage.setItem(AGENT_HISTORY_KEY, JSON.stringify(list));
    return true;
  } catch (err) {
    return false;
  }
}

function agentClientNormalizeContext(context){
  var src = context && typeof context === 'object' ? context : {};
  var out = {};
  if (typeof src.step === 'string' && /^[a-z][a-z0-9_-]{0,19}$/.test(src.step)) out.step = src.step;
  if (typeof src.emotion === 'string' && /^[\u4e00-\u9fff]{1,8}$/.test(src.emotion)) out.emotion = src.emotion;
  if (typeof src.reportId === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(src.reportId)) out.reportId = src.reportId;
  if (src.item9 === true || src.item9 === 1) out.item9 = true;
  return out;
}

function agentClientErrorCode(err){
  if (!err) return 'unknown';
  if (err.name === 'AbortError') return 'timeout';
  if (typeof err.code === 'string' && err.code) return err.code;
  if (typeof err.message === 'string' && err.message) return err.message.slice(0, 60);
  return 'unknown';
}

function agentClientPostJson(fetchImpl, url, body, timeoutMs, clientId){
  var controller = typeof AbortController === 'function' ? new AbortController() : null;
  var timer = controller ? setTimeout(function(){ try { controller.abort(); } catch (e) { /* ignore */ } }, timeoutMs) : null;
  var headers = { 'Content-Type': 'application/json' };
  if (clientId) headers['X-Client-Id'] = clientId;
  var init = { method: 'POST', headers: headers, body: JSON.stringify(body) };
  if (controller) init.signal = controller.signal;

  var timeoutFallback = null;
  var request = Promise.resolve().then(function(){ return fetchImpl(url, init); });
  if (!controller){
    var TimeoutError = new Error('timeout');
    TimeoutError.name = 'TimeoutError';
    timeoutFallback = new Promise(function(resolve, reject){
      setTimeout(function(){ reject(TimeoutError); }, timeoutMs);
    });
    request = Promise.race([request, timeoutFallback]);
  }
  return request.then(function(res){
    if (!res || typeof res !== 'object') throw Object.assign(new Error('bad_response'), { code: 'bad_response' });
    if (res.ok === false || (typeof res.status === 'number' && res.status >= 400)){
      throw Object.assign(new Error('http_' + res.status), { code: 'http_' + res.status });
    }
    return typeof res.json === 'function' ? res.json() : res;
  }).finally(function(){
    if (timer) clearTimeout(timer);
  });
}

/**
 * @param {{mode?:'local'|'server', endpoint?:string, storage?:any, fetchImpl?:Function,
 *          timeoutMs?:number, clientId?:string, historyLimit?:number}} [options]
 */
export function createAgentClient(options){
  var opts = options && typeof options === 'object' ? options : {};
  var mode = opts.mode === 'server' ? 'server' : 'local';
  var endpoint = typeof opts.endpoint === 'string' && opts.endpoint ? opts.endpoint : AGENT_DEFAULT_ENDPOINT;
  var storage = agentClientResolveStorage(opts.storage);
  var fetchImpl = typeof opts.fetchImpl === 'function'
    ? opts.fetchImpl
    : (typeof fetch === 'function' ? fetch : null);
  var timeoutMs = Number.isFinite(Number(opts.timeoutMs)) ? Math.max(1000, Math.min(120000, Number(opts.timeoutMs))) : AGENT_DEFAULT_TIMEOUT_MS;
  var clientId = typeof opts.clientId === 'string' && opts.clientId ? opts.clientId : null;

  function persist(messages, reply){
    var entries = [];
    for (var i = 0; i < messages.length; i += 1){
      entries.push({ role: messages[i].role, content: redactPii(messages[i].content) });
    }
    entries.push({ role: 'assistant', content: redactPii(String(reply || '')) });
    agentClientWriteHistory(storage, entries);
  }

  function localReply(messages, context, fallbackReason){
    var out = createAgentReply({ mode: 'scripted', messages: messages, context: context });
    if (fallbackReason) out.fallbackReason = fallbackReason;
    return out;
  }

  function send(messages, context){
    var safeMessages = normalizeMessages(messages);
    var ctx = context && typeof context === 'object' ? context : {};
    var lastUser = '';
    for (var i = safeMessages.length - 1; i >= 0; i -= 1){
      if (safeMessages[i].role === 'user'){ lastUser = safeMessages[i].content; break; }
    }

    /* 危机本地短路：不联网，固定话术（两种模式一致） */
    var safety = detectCrisis(lastUser, ctx);
    if (safety.level === 'high'){
      var crisis = createAgentReply({ mode: 'scripted', messages: safeMessages, context: ctx });
      persist(safeMessages, crisis.reply);
      return Promise.resolve({ reply: crisis.reply, safety: safety, mode: 'scripted', category: 'crisis' });
    }

    if (mode !== 'server' || typeof fetchImpl !== 'function'){
      var local = localReply(safeMessages, ctx, null);
      persist(safeMessages, local.reply);
      return Promise.resolve(local);
    }

    var body = { messages: safeMessages, context: agentClientNormalizeContext(ctx) };
    return agentClientPostJson(fetchImpl, endpoint, body, timeoutMs, clientId).then(function(data){
      var reply = data && typeof data.reply === 'string' ? data.reply : '';
      var clean = sanitizeReply(reply);
      if (!reply.trim() || !clean.text || clean.blocked){
        throw Object.assign(new Error('unsafe_or_empty_reply'), { code: 'unsafe_reply', sanitized: clean });
      }
      var outMode = data && typeof data.mode === 'string' ? data.mode : 'scripted';
      var outSafety = data && data.safety && typeof data.safety === 'object'
        ? {
            flag: Boolean(data.safety.flag),
            level: data.safety.level === 'high' || data.safety.level === 'watch' ? data.safety.level : 'none',
            reasons: Array.isArray(data.safety.reasons) ? data.safety.reasons.slice(0, 12).map(String) : []
          }
        : safety;
      var result = { reply: clean.text, safety: outSafety, mode: outMode };
      if (data && typeof data.requestId === 'string' && data.requestId) result.requestId = data.requestId;
      persist(safeMessages, result.reply);
      return result;
    }).catch(function(err){
      var fallback = localReply(safeMessages, ctx, null);
      fallback.mode = 'scripted-fallback';
      fallback.error = agentClientErrorCode(err);
      persist(safeMessages, fallback.reply);
      return fallback;
    });
  }

  function history(){
    return agentClientReadHistory(storage);
  }

  function clear(){
    return agentClientWriteHistory(storage, []);
  }

  /* 首次开场白：本地拼接，不走网络；「我是程序不是医生」在 AGENT.intro 里 */
  function greeting(isReturning){
    return isReturning ? AGENT.introReturning : AGENT.intro;
  }

  return {
    mode: mode,
    endpoint: endpoint,
    send: send,
    history: history,
    clear: clear,
    greeting: greeting
  };
}