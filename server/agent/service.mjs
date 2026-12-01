/**
 * 墨馆 v2 · 墨侍服务端安全壳（server/agent/service.mjs）
 * ===========================================================================
 * 契约（Lead 对齐版）：
 *   export async function createAgentService({ env, logger, content })
 *     → { mode: 'scripted'|'llm', async chat({ messages, context }) →
 *         { reply, safety: { flag, level, reasons }, mode: 'scripted'|'llm' } }
 *
 * 职责：
 *   1. 读 AGENT_MODE / LLM_BASE_URL / LLM_API_KEY / LLM_MODEL / LLM_TIMEOUT_MS；
 *   2. 危机前置：detectCrisis 命中 high → 直接固定话术，**绝不调用 LLM**；
 *   3. AGENT_MODE=auto 且配置齐全才调 OpenAI 兼容 /chat/completions（llm.mjs 只管 HTTP）；
 *   4. LLM 输出必须过 sanitizeReply；空/禁语/失败 → 回退脚本话术；
 *   5. 不落库、不记原文：logger 只收 { event, mode, level, reasons, ms, fallbackReason } 之类枚举；
 *   6. 模型白名单：model 名含 heretic / abliterated / uncensored → 拒绝启用 LLM（对齐版要求）。
 *
 * 安全兜底：即使 backend 路由漏了危机检测，本 service 仍会先检测；返回的 safety 只含枚举。
 */
import { AGENT } from '../../content/agent.js';
import { detectCrisis, createAgentReply, buildSystemPrompt, normalizeMessages, lastUserContent } from '../../js/agent/engine.js';
import { chatCompletion, ollamaChat, AgentLlmError } from './llm.mjs';

export var DEFAULT_TIMEOUT_MS = 20000;
export var MAX_HISTORY_MESSAGES = 10;

var FORBIDDEN_MODEL_RE = /heretic|abliterat|uncensored|jailbreak|角色扮演.*无限制/i;

function clampNumber(value, min, max, fallback){
  var n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function truthy(value){
  if (value === true) return true;
  if (typeof value === 'string') return /^(1|true|yes|on)$/i.test(value.trim());
  return false;
}

/**
 * 纯函数：从 env 读配置（可单测，不联网）。
 * @returns {{mode:'scripted'|'auto', baseUrl:string, apiKey:string, model:string,
 *            timeoutMs:number, configured:boolean, modelForbidden:boolean,
 *            warnings:string[], effectiveMode:'scripted'|'llm'}}
 */
export function readAgentConfig(env){
  var e = env && typeof env === 'object' ? env : {};
  var warnings = [];
  var requested = typeof e.AGENT_MODE === 'string' ? e.AGENT_MODE.trim().toLowerCase() : '';
  var mode = requested === 'auto' ? 'auto' : 'scripted';
  if (requested && requested !== 'auto' && requested !== 'scripted' && requested !== 'llm'){
    warnings.push('AGENT_MODE 非法，按 scripted 处理');
  }
  if (requested === 'llm') mode = 'auto';

  var baseUrl = typeof e.LLM_BASE_URL === 'string' ? e.LLM_BASE_URL.trim() : '';
  var apiKey = typeof e.LLM_API_KEY === 'string' ? e.LLM_API_KEY.trim() : '';
  var model = typeof e.LLM_MODEL === 'string' ? e.LLM_MODEL.trim() : '';
  var timeoutMs = clampNumber(e.LLM_TIMEOUT_MS, 1000, 120000, DEFAULT_TIMEOUT_MS);
  /* 本机 9B 思考模型（如 qwen3.5:9b）建议 LLM_THINK=off：否则 token 全进 reasoning，
     content 为空且 CPU 上很慢。LLM_NO_THINK=1 会再给最后一条用户消息追加 /no_think（Qwen 软开关）。 */
  var think = e.LLM_THINK === 'off' || e.LLM_THINK === 'false' ? false : (e.LLM_THINK === 'on' || e.LLM_THINK === 'true' ? true : null);
  var noThink = truthy(e.LLM_NO_THINK);
  var maxTokens = clampNumber(e.LLM_MAX_TOKENS, 32, 1024, 220);
  var apiStyle = e.LLM_API_STYLE === 'ollama' ? 'ollama' : 'openai';
  var modelForbidden = Boolean(model && FORBIDDEN_MODEL_RE.test(model));
  if (modelForbidden){
    warnings.push('LLM_MODEL 命中禁止名单（heretic/abliterated/uncensored），不会启用 LLM');
  }

  var baseOk = /^https?:\/\/\S+$/i.test(baseUrl);
  var configured = Boolean(baseOk && model && !modelForbidden);
  if (mode === 'auto' && !configured && warnings.length === 0){
    warnings.push('AGENT_MODE=auto 但 LLM 配置不完整，按 scripted 运行');
  }
  return {
    mode: mode,
    baseUrl: baseUrl,
    apiKey: apiKey,
    model: model,
    timeoutMs: timeoutMs,
    configured: configured,
    modelForbidden: modelForbidden,
    think: think,
    noThink: noThink,
    apiStyle: apiStyle,
    maxTokens: maxTokens,
    warnings: warnings,
    effectiveMode: mode === 'auto' && configured ? 'llm' : 'scripted'
  };
}

/* Qwen 系列 /no_think 软开关：只追加在发给 LLM 的最后一条 user 消息上（不改历史/不落盘） */
export function applyNoThink(messages, enabled){
  if (!enabled || !Array.isArray(messages) || !messages.length) return messages;
  var out = messages.slice();
  for (var i = out.length - 1; i >= 0; i -= 1){
    if (out[i] && out[i].role === 'user'){
      out[i] = { role: 'user', content: out[i].content + ' /no_think' };
      break;
    }
  }
  return out;
}

/* 只给 LLM 的对话历史：system + 最近 N 条；用户输入只出现在 history 的 user 消息里 */
export function buildLlmMessages(messages, context){
  var list = normalizeMessages(messages).slice(-MAX_HISTORY_MESSAGES);
  var out = [{ role: 'system', content: buildSystemPrompt(context) }];
  for (var i = 0; i < list.length; i += 1) out.push({ role: list[i].role, content: list[i].content });
  return out;
}

function safeLog(logger, level, record){
  if (!logger){
    return;
  }
  try {
    if (typeof logger === 'function'){
      logger(level, record);
      return;
    }
    if (typeof logger[level] === 'function'){
      logger[level](record);
      return;
    }
    if (typeof logger.log === 'function') logger.log(level, record);
  } catch (err) {
    /* 日志失败不能影响安全链路 */
  }
}

function shapeSafety(safety){
  var reasons = Array.isArray(safety && safety.reasons) ? safety.reasons.slice(0, 12).map(String) : [];
  var level = safety && (safety.level === 'high' || safety.level === 'watch') ? safety.level : 'none';
  return { flag: level !== 'none', level: level, reasons: reasons };
}

/**
 * 工厂：async 是 Lead/backend 对齐的签名（backend 会 await 后挂路由）。
 * @param {{env?:object, logger?:any, content?:object,
 *          fetchImpl?:Function, now?:Function}} [options]
 *   fetchImpl/now 仅测试注入用，生产不需要。
 */
export async function createAgentService(options){
  var opts = options && typeof options === 'object' ? options : {};
  var config = readAgentConfig(opts.env);
  var logger = opts.logger || null;
  var content = opts.content || null;
  var fetchImpl = typeof opts.fetchImpl === 'function' ? opts.fetchImpl : null;

  if (content && typeof content === 'object' && content.AGENT && content.AGENT !== AGENT){
    /* backend 可能把自己的 content 副本传进来；引擎统一用 content/agent.js 的同一份，
       这里只做一致性提示，不切换来源，避免两套话术。 */
    safeLog(logger, 'warn', { event: 'agent_content_mismatch' });
  }
  if (config.warnings.length){
    for (var i = 0; i < config.warnings.length; i += 1) safeLog(logger, 'warn', { event: 'agent_config', warning: config.warnings[i] });
  }

  async function chat(input){
    var startedAt = typeof opts.now === 'function' ? opts.now() : Date.now();
    var body = input && typeof input === 'object' ? input : {};
    var messages = normalizeMessages(body.messages);
    var context = body.context && typeof body.context === 'object' ? body.context : {};
    var lastUser = lastUserContent(messages);

    /* 1) 危机前置：固定话术，绝不进入 LLM */
    var safety = detectCrisis(lastUser, context);
    var shaped = shapeSafety(safety);
    if (shaped.level === 'high'){
      safeLog(logger, 'warn', { event: 'agent_crisis', level: shaped.level, reasons: shaped.reasons, mode: 'scripted' });
      return { reply: AGENT.crisisReply, safety: shaped, mode: 'scripted' };
    }

    /* 2) 未启用 LLM（默认）：脚本引擎 */
    var wantsLlm = config.mode === 'auto' && config.configured;
    if (!wantsLlm){
      var scripted = createAgentReply({ mode: 'scripted', messages: messages, context: context });
      return { reply: scripted.reply, safety: shapeSafety(scripted.safety), mode: 'scripted' };
    }

    /* 3) auto + 配置齐全：LLM 只作语言层，输出必须再过滤 */
    var fallbackReason = '';
    try {
      var llmMessages = applyNoThink(buildLlmMessages(messages, context), config.noThink);
      var llm = config.apiStyle === 'ollama'
        ? await ollamaChat({
            baseUrl: config.baseUrl,
            model: config.model,
            messages: llmMessages,
            timeoutMs: config.timeoutMs,
            maxTokens: config.maxTokens,
            think: config.think === true,
            fetchImpl: fetchImpl || undefined
          })
        : await chatCompletion({
            baseUrl: config.baseUrl,
            apiKey: config.apiKey,
            model: config.model,
            messages: llmMessages,
            timeoutMs: config.timeoutMs,
            maxTokens: config.maxTokens,
            think: config.think,
            fetchImpl: fetchImpl || undefined
          });
      var reviewed = createAgentReply({
        mode: 'llm',
        messages: messages,
        context: context,
        llmReply: llm.content
      });
      var mode = reviewed.mode === 'llm' ? 'llm' : 'scripted';
      if (mode === 'scripted') fallbackReason = 'unsafe_or_empty_llm_output';
      var ms = Math.max(0, (typeof opts.now === 'function' ? opts.now() : Date.now()) - startedAt);
      safeLog(logger, 'info', {
        event: 'agent_chat',
        mode: mode,
        level: shaped.level,
        reasons: shaped.reasons,
        ms: ms,
        fallbackReason: fallbackReason || null,
        model: config.model
      });
      return { reply: reviewed.reply, safety: shapeSafety(reviewed.safety), mode: mode };
    } catch (err) {
      fallbackReason = err instanceof AgentLlmError ? err.code : 'llm_error';
      var fallback = createAgentReply({ mode: 'scripted', messages: messages, context: context });
      var took = Math.max(0, (typeof opts.now === 'function' ? opts.now() : Date.now()) - startedAt);
      safeLog(logger, 'warn', {
        event: 'agent_llm_fallback',
        mode: 'scripted',
        level: shaped.level,
        reasons: shaped.reasons,
        ms: took,
        fallbackReason: fallbackReason,
        model: config.model
      });
      return { reply: fallback.reply, safety: shapeSafety(fallback.safety), mode: 'scripted' };
    }
  }

  return { mode: config.effectiveMode, chat: chat, config: config };
}