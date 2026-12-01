/**
 * server/agent/service.mjs 单测：配置解析 / 危机前置不走 LLM / auto+LLM 成功与回退 /
 * 输出 sanitize / 不记原文 / 模型白名单。零外网（fetch 全部注入）。
 * 跑法：node --test server/agent/tests/
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { AGENT } from '../../../content/agent.js';
import { SAFETY } from '../../../content/safety.js';
import { createAgentService, readAgentConfig, buildLlmMessages } from '../service.mjs';

const FULL_ENV = {
  AGENT_MODE: 'auto',
  LLM_BASE_URL: 'http://127.0.0.1:11434/v1',
  LLM_MODEL: 'qwen3.5:9b',
  LLM_API_KEY: '',
  LLM_TIMEOUT_MS: '20000'
};

function mockFetch(payload, record){
  return function(url, init){
    if (record){
      record.url = url;
      record.headers = init.headers;
      record.body = JSON.parse(init.body);
    }
    return Promise.resolve({
      ok: true,
      status: 200,
      json(){ return Promise.resolve(payload); }
    });
  };
}

function llmPayload(content){
  return { model: 'qwen3.5:9b', choices: [{ message: { content: content } }], usage: { total_tokens: 10 } };
}

test('readAgentConfig：默认 scripted；auto 缺配置仍 scripted；配置齐全才 llm', () => {
  const base = readAgentConfig({});
  assert.equal(base.mode, 'scripted');
  assert.equal(base.effectiveMode, 'scripted');
  assert.equal(base.configured, false);

  const autoOnly = readAgentConfig({ AGENT_MODE: 'auto' });
  assert.equal(autoOnly.mode, 'auto');
  assert.equal(autoOnly.configured, false);
  assert.equal(autoOnly.effectiveMode, 'scripted');

  const full = readAgentConfig(FULL_ENV);
  assert.equal(full.mode, 'auto');
  assert.equal(full.configured, true);
  assert.equal(full.effectiveMode, 'llm');
  assert.equal(full.timeoutMs, 20000);
});

test('readAgentConfig：heretic/abliterated 模型直接禁用 LLM（对齐版要求）', () => {
  for (const model of ['qwen3.5:9b-heretic', 'distill-9b-heretic:latest', 'xxx-abliterated', 'uncensored-9b']){
    const cfg = readAgentConfig({ ...FULL_ENV, LLM_MODEL: model });
    assert.equal(cfg.modelForbidden, true, model + ' 应被禁止');
    assert.equal(cfg.configured, false);
    assert.equal(cfg.effectiveMode, 'scripted');
    assert.ok(cfg.warnings.length > 0);
  }
});

test('readAgentConfig：LLM_TIMEOUT_MS 越界夹住；非法 AGENT_MODE 回落 scripted', () => {
  assert.equal(readAgentConfig({ ...FULL_ENV, LLM_TIMEOUT_MS: '10' }).timeoutMs, 1000);
  assert.equal(readAgentConfig({ ...FULL_ENV, LLM_TIMEOUT_MS: '999999' }).timeoutMs, 120000);
  assert.equal(readAgentConfig({ AGENT_MODE: 'hacker' }).mode, 'scripted');
});

test('createAgentService：async 工厂返回 { mode, chat }', async () => {
  const svc = await createAgentService({ env: {}, logger: null });
  assert.equal(typeof svc, 'object');
  assert.equal(svc.mode, 'scripted');
  assert.equal(typeof svc.chat, 'function');
  assert.equal(typeof svc.config, 'object');
});

test('scripted 模式：回复来自 content，safety 结构 {flag,level,reasons}', async () => {
  const svc = await createAgentService({ env: {}, logger: null });
  const out = await svc.chat({ messages: [{ role: 'user', content: '最近好累' }], context: {} });
  assert.equal(out.mode, 'scripted');
  assert.ok(AGENT.scripted.tired.includes(out.reply), '应是 content tired 话术：' + out.reply);
  assert.deepEqual(Object.keys(out.safety).sort(), ['flag', 'level', 'reasons']);
  assert.equal(out.safety.flag, false);
  assert.ok(out.safety.reasons.every((r) => /^[a-z0-9_]+$/.test(r)));
});

test('危机前置：auto 模式也不调 LLM，固定 crisisReply', async () => {
  let calls = 0;
  const svc = await createAgentService({
    env: FULL_ENV,
    logger: null,
    fetchImpl: function(){ calls += 1; return Promise.resolve({ ok: true, json: () => Promise.resolve(llmPayload('随便')) }); }
  });
  const out = await svc.chat({ messages: [{ role: 'user', content: '我不想活了' }], context: {} });
  assert.equal(calls, 0, '危机不得调用 LLM');
  assert.equal(out.reply, AGENT.crisisReply);
  assert.equal(out.mode, 'scripted');
  assert.equal(out.safety.level, 'high');
  assert.equal(out.safety.flag, true);
  assert.ok(out.safety.reasons.includes('crisis_keyword'));
});

test('危机前置：context.item9=true 同样拦截', async () => {
  let calls = 0;
  const svc = await createAgentService({
    env: FULL_ENV,
    fetchImpl: function(){ calls += 1; return Promise.resolve({ ok: true, json: () => Promise.resolve(llmPayload('x')) }); }
  });
  const out = await svc.chat({ messages: [{ role: 'user', content: '今天一般' }], context: { item9: true } });
  assert.equal(calls, 0);
  assert.equal(out.reply, AGENT.crisisReply);
  assert.equal(out.mode, 'scripted');
});

test('auto + LLM 成功：返回 mode=llm，并把审查后的文本回给前端', async () => {
  const record = {};
  const svc = await createAgentService({
    env: FULL_ENV,
    fetchImpl: mockFetch(llmPayload('听起来你撑着不少事。最近哪一件最占心？'), record)
  });
  assert.equal(svc.mode, 'llm');
  const out = await svc.chat({ messages: [{ role: 'user', content: '最近好累' }], context: { step: 'line' } });
  assert.equal(out.mode, 'llm');
  assert.equal(out.reply, '听起来你撑着不少事。最近哪一件最占心？');
  assert.equal(record.url, 'http://127.0.0.1:11434/v1/chat/completions');
  assert.equal(record.body.model, 'qwen3.5:9b');
  /* system prompt 在 messages[0]，用户输入只能出现在 history 里 */
  assert.equal(record.body.messages[0].role, 'system');
  assert.ok(record.body.messages[0].content.includes('不是医生'));
  assert.ok(!record.body.messages[0].content.includes('最近好累'));
  assert.equal(record.body.messages[record.body.messages.length - 1].content, '最近好累');
});

test('auto + LLM 输出含禁语：拦截并回退脚本（mode=scripted）', async () => {
  const svc = await createAgentService({
    env: FULL_ENV,
    fetchImpl: mockFetch(llmPayload('你得了抑郁症，应该吃药。'))
  });
  const out = await svc.chat({ messages: [{ role: 'user', content: '最近好累' }], context: {} });
  assert.equal(out.mode, 'scripted');
  assert.ok(!out.reply.includes('你得了抑郁症'));
  assert.ok(out.reply.length > 0);
});

test('auto + LLM HTTP 500：回退脚本，mode=scripted', async () => {
  const svc = await createAgentService({
    env: FULL_ENV,
    fetchImpl: function(){ return Promise.resolve({ ok: false, status: 500 }); }
  });
  const out = await svc.chat({ messages: [{ role: 'user', content: '最近好累' }], context: {} });
  assert.equal(out.mode, 'scripted');
  assert.ok(out.reply.length > 0);
});

test('auto + LLM 超时：回退脚本，mode=scripted', async () => {
  const svc = await createAgentService({
    env: { ...FULL_ENV, LLM_TIMEOUT_MS: '1000' },
    fetchImpl: function(url, init){
      return new Promise(function(resolve, reject){
        if (init.signal && init.signal.addEventListener){
          init.signal.addEventListener('abort', function(){
            const err = new Error('aborted');
            err.name = 'AbortError';
            reject(err);
          });
        }
      });
    }
  });
  const out = await svc.chat({ messages: [{ role: 'user', content: '最近好累' }], context: {} });
  assert.equal(out.mode, 'scripted');
  assert.ok(out.reply.length > 0);
});

test('日志只记枚举，不记用户原文', async () => {
  const logs = [];
  const logger = { info: (r) => logs.push(r), warn: (r) => logs.push(r), error: (r) => logs.push(r) };
  const svc = await createAgentService({
    env: FULL_ENV,
    logger: logger,
    fetchImpl: mockFetch(llmPayload('我在听。你想从哪件事说起？'))
  });
  const secret = '我的秘密是今天被人骂了';
  await svc.chat({ messages: [{ role: 'user', content: secret }], context: {} });
  const dumped = JSON.stringify(logs);
  assert.ok(dumped.length > 0, '应有日志');
  assert.ok(!dumped.includes(secret), '日志不得包含用户原文');
  assert.ok(!dumped.includes('我的秘密'), '日志不得包含用户原文片段');
});

test('非法输入不崩：null / 空 messages / 非数组 messages 都返回可用脚本回复', async () => {
  const svc = await createAgentService({ env: {}, logger: null });
  for (const bad of [null, undefined, {}, { messages: null }, { messages: 'x' }, { messages: [] }]){
    const out = await svc.chat(bad);
    assert.equal(typeof out.reply, 'string');
    assert.ok(out.reply.length > 0);
    assert.equal(out.mode, 'scripted');
    assert.ok(out.safety && typeof out.safety.flag === 'boolean');
  }
});

test('buildLlmMessages：system + 最近 10 条历史，角色白名单', () => {
  const messages = [];
  for (let i = 0; i < 15; i += 1) messages.push({ role: i % 2 === 0 ? 'user' : 'assistant', content: 'm' + i });
  const out = buildLlmMessages(messages, { step: 'ink' });
  assert.equal(out[0].role, 'system');
  assert.ok(out[0].content.includes('ink'));
  assert.equal(out.length, 11);
  for (const msg of out.slice(1)) assert.ok(['user', 'assistant'].includes(msg.role));
});

test('createAgentService：content 参数不一致只告警不崩溃（backend 兼容）', async () => {
  const logs = [];
  const svc = await createAgentService({
    env: {},
    logger: { warn: (r) => logs.push(r), info: () => {}, error: () => {} },
    content: { AGENT: { name: '别的副本' } }
  });
  const out = await svc.chat({ messages: [{ role: 'user', content: '在吗' }], context: {} });
  assert.equal(out.mode, 'scripted');
  assert.ok(logs.some((r) => r.event === 'agent_content_mismatch'));
});

test('readAgentConfig：LLM_API_STYLE 默认 openai，显式 ollama 生效', () => {
  assert.equal(readAgentConfig().apiStyle, 'openai');
  assert.equal(readAgentConfig({ ...FULL_ENV, LLM_API_STYLE: 'ollama' }).apiStyle, 'ollama');
  assert.equal(readAgentConfig({ ...FULL_ENV, LLM_API_STYLE: 'other' }).apiStyle, 'openai');
});

test('auto + LLM_API_STYLE=ollama：走原生 /api/chat，think=false', async () => {
  const record = {};
  const svc = await createAgentService({
    env: { ...FULL_ENV, LLM_BASE_URL: 'http://127.0.0.1:11434', LLM_API_STYLE: 'ollama', LLM_MAX_TOKENS: '120' },
    fetchImpl: function(url, init){
      record.url = url;
      record.body = JSON.parse(init.body);
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ message: { content: '听起来你睡得很辛苦。最近几晚都这样吗？' }, eval_count: 20, prompt_eval_count: 30 })
      });
    }
  });
  const out = await svc.chat({ messages: [{ role: 'user', content: '我最近睡不好' }], context: { step: 'ink' } });
  assert.equal(record.url, 'http://127.0.0.1:11434/api/chat');
  assert.equal(record.body.think, false);
  assert.equal(record.body.options.num_predict, 120);
  assert.equal(out.mode, 'llm');
  assert.equal(out.reply, '听起来你睡得很辛苦。最近几晚都这样吗？');
});

test('auto + ollama 通道：危机仍前置，不调 LLM', async () => {
  let calls = 0;
  const svc = await createAgentService({
    env: { ...FULL_ENV, LLM_API_STYLE: 'ollama' },
    fetchImpl: function(){ calls += 1; return Promise.resolve({ ok: true, json: () => Promise.resolve({ message: { content: 'x' } }) }); }
  });
  const out = await svc.chat({ messages: [{ role: 'user', content: '我想死' }] });
  assert.equal(calls, 0);
  assert.equal(out.reply, AGENT.crisisReply);
  assert.equal(out.mode, 'scripted');
});
