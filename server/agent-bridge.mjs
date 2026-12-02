// 墨馆后端 · 墨侍服务桥（backend 所有）
// 职责：
// 1) 动态加载 agent 队友的 server/agent/service.mjs（未就绪时回退到内置脚本 stub）；
// 2) 危机前置：命中 SAFETY.crisisKeywords 或 context.item9 → 固定 AGENT.crisisReply，绝不进 LLM；
// 3) 服务失败/超时 → 回退脚本回复（mode 仍报 scripted，另给 fallback=true）；
// 4) 只回 reasons 枚举，不记录原文、不落库（安全计数由路由写 safety_events）。
import { AGENT } from '../content/agent.js';
import { SAFETY } from '../content/safety.js';

export const AGENT_MODES_FALLBACK = 'scripted';

/** 危机关键词检测（返回 reasons 枚举，不返回命中的原文） */
export function detectMessageCrisis(messages, context = {}) {
  const reasons = [];
  let level = 'none';
  const list = Array.isArray(messages) ? messages : [];
  for (const message of list) {
    if (!message || message.role !== 'user' || typeof message.content !== 'string') continue;
    if (SAFETY.crisisKeywords.some((word) => message.content.includes(word))) {
      if (!reasons.includes('crisis_keyword')) reasons.push('crisis_keyword');
      level = 'high';
    }
  }
  if (context && context.item9 === true) {
    if (!reasons.includes('phq9_item9')) reasons.push('phq9_item9');
    level = 'high';
  }
  return { flag: level === 'high', level, reasons };
}

/**
 * 校验并归一化 messages（最多 maxMessageCount 条，每条 ≤ maxMessageLength 字符）。
 * @param {unknown} messages
 * @param {{maxMessageCount: number, maxMessageLength: number}} options
 */
export function normalizeMessages(messages, { maxMessageCount, maxMessageLength }) {
  if (!Array.isArray(messages) || messages.length === 0) {
    return { ok: false, error: 'invalid_messages' };
  }
  if (messages.length > maxMessageCount) return { ok: false, error: 'too_many_messages' };
  const out = [];
  for (const item of messages) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return { ok: false, error: 'invalid_messages' };
    const role = item.role;
    const content = item.content;
    if (role !== 'user' && role !== 'assistant') return { ok: false, error: 'invalid_messages' };
    if (typeof content !== 'string') return { ok: false, error: 'invalid_messages' };
    const text = content.trim();
    if (text.length === 0 || text.length > maxMessageLength) return { ok: false, error: 'invalid_message_length' };
    out.push({ role, content: text });
  }
  return { ok: true, messages: out };
}

function scriptedFallbackReply(messages) {
  const lastUser = Array.isArray(messages) ? [...messages].reverse().find((item) => item.role === 'user') : null;
  if (!lastUser || lastUser.content.trim().length === 0) return AGENT.scripted.short[0];
  if (lastUser.content.trim().length <= 2) return AGENT.scripted.short[0];
  return AGENT.scripted.unknown[0];
}

/** 内置脚本 stub（server/agent/service.mjs 未就绪时使用） */
export function createScriptedStubService() {
  return {
    mode: 'scripted',
    source: 'stub',
    async chat({ messages }) {
      return {
        reply: scriptedFallbackReply(messages),
        safety: { flag: false, level: 'none', reasons: [] },
        mode: 'scripted'
      };
    }
  };
}

/**
 * 加载 agent 服务：优先 server/agent/service.mjs，失败回退 stub。
 * agent 契约（Lead 确认）：export async function createAgentService({env, logger, content}) →
 *   {mode, chat({messages, context}) → Promise<{reply, safety:{flag,level,reasons}, mode}>}
 */
export async function loadAgentService({ config, logger = console, env = process.env, content = null }) {
  let module = null;
  try {
    module = await import('./agent/service.mjs');
  } catch (error) {
    const missing = error && (error.code === 'ERR_MODULE_NOT_FOUND' || error.code === 'MODULE_NOT_FOUND');
    if (!missing) logger?.warn?.({ event: 'agent.load_failed', reason: String(error?.message ?? error).slice(0, 200) });
    return { service: createScriptedStubService(), loaded: false, error: missing ? 'missing' : 'load_failed' };
  }
  try {
    let service = null;
    if (typeof module.createAgentService === 'function') {
      service = await module.createAgentService({ env, logger, content, config });
    } else if (module.default && typeof module.default.createAgentService === 'function') {
      service = await module.default.createAgentService({ env, logger, content, config });
    } else if (module.default && typeof module.default.chat === 'function') {
      service = module.default;
    } else if (typeof module.chat === 'function') {
      service = module;
    }
    if (!service || typeof service.chat !== 'function') {
      logger?.warn?.({ event: 'agent.invalid_export', reason: 'missing createAgentService/chat' });
      return { service: createScriptedStubService(), loaded: false, error: 'invalid_export' };
    }
    if (typeof service.mode !== 'string') service.mode = config?.agentMode ?? 'scripted';
    return { service, loaded: true, error: null };
  } catch (error) {
    logger?.warn?.({ event: 'agent.init_failed', reason: String(error?.message ?? error).slice(0, 200) });
    return { service: createScriptedStubService(), loaded: false, error: 'init_failed' };
  }
}

function normalizeSafety(value) {
  if (!value || typeof value !== 'object') return { flag: false, level: 'none', reasons: [] };
  const level = value.level === 'high' || value.level === 'watch' ? value.level : 'none';
  const reasons = Array.isArray(value.reasons) ? value.reasons.filter((item) => typeof item === 'string').slice(0, 8) : [];
  return { flag: value.flag === true || level === 'high', level, reasons };
}

/**
 * 创建路由可用的墨侍桥（危机前置 + 失败回退）。
 * @param {{config: any, logger?: Console, service?: {mode?: string, chat: Function}|null, loaded?: boolean}} options
 */
export function createAgentBridge({ config, logger = console, service = null, loaded = false } = {}) {
  const active = service && typeof service.chat === 'function' ? service : createScriptedStubService();
  // 以 agent 服务的自我报告为准：只有它明确进入 llm 模式，health.features.llm 才为 true
  const mode = active.mode === 'llm' ? 'llm' : 'scripted';
  const llmEnabled = mode === 'llm';

  async function chat({ messages, context = {}, clientHash = null }) {
    void clientHash;
    const crisis = detectMessageCrisis(messages, context);
    if (crisis.flag) {
      return {
        reply: AGENT.crisisReply,
        safety: { flag: true, level: 'high', reasons: crisis.reasons },
        mode: 'scripted',
        crisis: true,
        fallback: false
      };
    }
    try {
      const result = await active.chat({ messages, context });
      const reply = result && typeof result.reply === 'string' ? result.reply.trim() : '';
      if (reply.length === 0) throw new Error('empty_reply');
      return {
        reply,
        safety: normalizeSafety(result.safety),
        mode: typeof result.mode === 'string' ? result.mode : 'scripted',
        crisis: false,
        fallback: false
      };
    } catch (error) {
      logger?.warn?.({ event: 'agent.fallback', reason: String(error?.message ?? error).slice(0, 200) });
      return {
        reply: scriptedFallbackReply(messages),
        safety: { flag: false, level: 'none', reasons: [] },
        mode: 'scripted',
        crisis: false,
        fallback: true
      };
    }
  }

  return {
    mode,
    llmEnabled,
    loaded: Boolean(loaded),
    service: active,
    chat
  };
}