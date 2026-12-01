/**
 * 墨侍服务端冒烟测试（放在 tests/unit/ 是为了被 npm test 的 glob 覆盖）。
 * 完整用例在 server/agent/tests/（24 项）；这里只锁关键安全行为，避免 CI 漏掉。
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { AGENT } from '../../content/agent.js';
import { createAgentService, readAgentConfig } from '../../server/agent/service.mjs';

const FULL_ENV = {
  AGENT_MODE: 'auto',
  LLM_BASE_URL: 'http://127.0.0.1:11434/v1',
  LLM_MODEL: 'qwen3.5:9b'
};

test('service 冒烟：async 工厂 + 脚本模式 + 危机前置不走 LLM', async () => {
  const svc = await createAgentService({ env: {}, logger: null });
  assert.equal(typeof svc.chat, 'function');
  assert.equal(svc.mode, 'scripted');

  const plain = await svc.chat({ messages: [{ role: 'user', content: '最近好累' }] });
  assert.equal(plain.mode, 'scripted');
  assert.ok(plain.reply.length > 0);
  assert.equal(typeof plain.safety.flag, 'boolean');

  let calls = 0;
  const autoSvc = await createAgentService({
    env: FULL_ENV,
    fetchImpl: function(){ calls += 1; return Promise.resolve({ ok: true, json: () => Promise.resolve({ choices: [{ message: { content: 'x' } }] }) }); }
  });
  const crisis = await autoSvc.chat({ messages: [{ role: 'user', content: '我想死' }] });
  assert.equal(calls, 0);
  assert.equal(crisis.reply, AGENT.crisisReply);
  assert.equal(crisis.mode, 'scripted');
  assert.equal(crisis.safety.level, 'high');
});

test('service 冒烟：heretic 模型不会启用 LLM', () => {
  const cfg = readAgentConfig({ ...FULL_ENV, LLM_MODEL: 'qwen3.5-9b-heretic:latest' });
  assert.equal(cfg.configured, false);
  assert.equal(cfg.effectiveMode, 'scripted');
});

test('service 冒烟：LLM 输出禁语被拦截回退脚本', async () => {
  const svc = await createAgentService({
    env: FULL_ENV,
    fetchImpl: function(){
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ choices: [{ message: { content: '你得了抑郁症，应该吃药。' } }] }) });
    }
  });
  const out = await svc.chat({ messages: [{ role: 'user', content: '最近好累' }] });
  assert.equal(out.mode, 'scripted');
  assert.ok(!out.reply.includes('你得了抑郁症'));
});