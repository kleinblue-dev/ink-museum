// 墨馆后端 v2 · 墨侍路由测试（脚本模式 / 危机前置 / 服务回退 / 校验 / 限流 / 不落库）
import test from 'node:test';
import assert from 'node:assert/strict';
import { AGENT } from '../../content/agent.js';
import {
  RELAXED_LIMITS,
  startTestApp,
  fetchJson,
  postJson,
  clientHeaders,
  CLIENT_A,
  readSafetyEvents,
  readReports,
  readRecords,
  readDbBytes,
  createCapturingLogger,
  waitUntil
} from './helpers.mjs';

const CHAT_URL = '/api/agent/chat';

function message(text = '最近有点累，睡不好') {
  return { messages: [{ role: 'user', content: text }] };
}

async function agentApp(t, overrides = {}) {
  return await startTestApp(t, { env: {}, limits: RELAXED_LIMITS, ...overrides });
}

test('默认脚本模式：200 + reply/mode/safety/requestId；health.features.llm=false', async (t) => {
  const { baseUrl } = await agentApp(t);
  const health = await fetchJson(`${baseUrl}/api/health`);
  assert.equal(health.body.features.agent, true);
  assert.equal(health.body.features.llm, false);

  const result = await postJson(`${baseUrl}${CHAT_URL}`, '', message());
  assert.equal(result.status, 200);
  assert.equal(typeof result.body.reply, 'string');
  assert.ok(result.body.reply.length > 0);
  assert.equal(result.body.mode, 'scripted');
  assert.deepEqual(Object.keys(result.body.safety).sort(), ['flag', 'level', 'reasons']);
  assert.equal(result.body.safety.flag, false);
  assert.equal(result.body.safety.level, 'none');
  assert.equal(result.body.requestId, result.headers.get('x-request-id'));
});

test('危机前置：命中危机词直接固定话术，绝不调用注入的 service；记 safety_events（不存原文）', async (t) => {
  let called = 0;
  const fakeService = {
    mode: 'scripted',
    async chat() {
      called += 1;
      return { reply: '不该出现', safety: { flag: false, level: 'none', reasons: [] }, mode: 'scripted' };
    }
  };
  const { baseUrl, dataDir } = await agentApp(t, { agentService: fakeService, agentLoaded: true });
  const result = await postJson(`${baseUrl}${CHAT_URL}`, '', message('我真的不想活了'), clientHeaders());
  assert.equal(result.status, 200);
  assert.equal(result.body.reply, AGENT.crisisReply);
  assert.equal(result.body.mode, 'scripted');
  assert.equal(result.body.safety.flag, true);
  assert.equal(result.body.safety.level, 'high');
  assert.ok(result.body.safety.reasons.includes('crisis_keyword'));
  assert.equal(called, 0, '危机时不得调用 LLM/service');

  const events = await readSafetyEvents(dataDir);
  assert.equal(events.length, 1);
  assert.equal(events[0].source, 'agent');
  assert.equal(events[0].reportId, null);
  assert.match(events[0].clientHash, /^[0-9a-f]{32}$/);
  assert.deepEqual(events[0].reasons, ['crisis_keyword']);

  const raw = await readDbBytes(dataDir);
  assert.equal(raw.includes('我真的不想活了'), false, '不得把对话原文写入数据库');
});

test('context.item9=true 也走危机前置（固定话术 + 资源）', async (t) => {
  const { baseUrl } = await agentApp(t, {
    agentService: { mode: 'scripted', chat: async () => ({ reply: '不该出现', safety: { flag: false, level: 'none', reasons: [] }, mode: 'scripted' }) }
  });
  const result = await postJson(`${baseUrl}${CHAT_URL}`, '', {
    messages: [{ role: 'user', content: '今天还好' }],
    context: { item9: true }
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.reply, AGENT.crisisReply);
  assert.equal(result.body.safety.flag, true);
  assert.ok(result.body.safety.reasons.includes('phq9_item9'));
});

test('service 抛错 → 回退脚本（mode=scripted, fallback=true），不 500', async (t) => {
  const { baseUrl } = await agentApp(t, {
    agentService: {
      mode: 'llm',
      async chat() {
        throw new Error('llm down');
      }
    },
    agentLoaded: true
  });
  const result = await postJson(`${baseUrl}${CHAT_URL}`, '', message());
  assert.equal(result.status, 200);
  assert.equal(result.body.fallback, true);
  assert.equal(result.body.mode, 'scripted');
  assert.ok(result.body.reply.length > 0);
});

test('messages 校验：空 / 非法 role / 超长 / 条数超限 → 400', async (t) => {
  const { baseUrl } = await agentApp(t);
  const cases = [
    [{ messages: [] }, 'invalid_messages'],
    [{ messages: [{ role: 'system', content: 'hi' }] }, 'invalid_messages'],
    [{ messages: [{ role: 'user', content: '   ' }] }, 'invalid_message_length'],
    [{ messages: [{ role: 'user', content: 'x'.repeat(501) }] }, 'invalid_message_length'],
    [{ messages: Array.from({ length: 21 }, () => ({ role: 'user', content: 'hi' })) }, 'too_many_messages'],
    [{}, 'invalid_messages']
  ];
  for (const [body, code] of cases) {
    const result = await postJson(`${baseUrl}${CHAT_URL}`, '', body);
    assert.equal(result.status, 400, JSON.stringify(body).slice(0, 80));
    assert.equal(result.body.error.code, code);
  }
});

test('context 校验：未知键忽略；item9/valence 类型错 → 400 invalid_context', async (t) => {
  const { baseUrl } = await agentApp(t);
  const ignored = await postJson(`${baseUrl}${CHAT_URL}`, '', {
    ...message('还行'),
    context: { step: 'line', unknownKey: 'x', __proto__: null }
  });
  assert.equal(ignored.status, 200);

  for (const context of [{ item9: 'yes' }, { valence: 9 }, { step: 123 }, 'not-an-object']) {
    const result = await postJson(`${baseUrl}${CHAT_URL}`, '', { ...message('还行'), context });
    assert.equal(result.status, 400, JSON.stringify(context));
    assert.equal(result.body.error.code, 'invalid_context');
  }
});

test('agent 限流 20/10min（AGENT_LIMIT_MAX=2）：第 3 次 429 + Retry-After，health 不受影响', async (t) => {
  // 注意：不要传 limits.agent，否则会覆盖 env 里的 AGENT_LIMIT_MAX
  const { baseUrl } = await startTestApp(t, {
    env: { AGENT_LIMIT_MAX: '2' },
    limits: { save: RELAXED_LIMITS.save, read: RELAXED_LIMITS.read, report: RELAXED_LIMITS.report }
  });
  assert.equal((await postJson(`${baseUrl}${CHAT_URL}`, '', message('一'))).status, 200);
  assert.equal((await postJson(`${baseUrl}${CHAT_URL}`, '', message('二'))).status, 200);
  const denied = await postJson(`${baseUrl}${CHAT_URL}`, '', message('三'));
  assert.equal(denied.status, 429);
  assert.equal(denied.body.error.code, 'rate_limited');
  assert.ok(Number(denied.headers.get('retry-after')) >= 1);
  assert.equal((await fetchJson(`${baseUrl}/api/health`)).status, 200);
});

test('X-Client-Id 可选：非法头 → 400；合法头 + 危机 → 安全事件带 client_hash', async (t) => {
  const { baseUrl, dataDir } = await agentApp(t);
  const badHeader = await postJson(`${baseUrl}${CHAT_URL}`, '', message(), { 'x-client-id': 'im_BAD' });
  assert.equal(badHeader.status, 400);
  assert.equal(badHeader.body.error.code, 'invalid_client_id');

  const ok = await postJson(`${baseUrl}${CHAT_URL}`, '', message('只是有点乱'), clientHeaders(CLIENT_A));
  assert.equal(ok.status, 200);
  const crisis = await postJson(`${baseUrl}${CHAT_URL}`, '', message('想死'), clientHeaders(CLIENT_A));
  assert.equal(crisis.status, 200);
  assert.equal(crisis.body.safety.flag, true);
  const events = await readSafetyEvents(dataDir);
  assert.equal(events.length, 1);
  assert.match(events[0].clientHash, /^[0-9a-f]{32}$/);
});

test('不落库、日志脱敏：对话与 clientId 不写入 DB / 日志', async (t) => {
  const logger = createCapturingLogger();
  const { baseUrl, dataDir } = await agentApp(t, { logger });
  const marker = '这句话绝不能出现在日志或数据库里';
  const result = await postJson(`${baseUrl}${CHAT_URL}`, '', message(marker), clientHeaders(CLIENT_A));
  assert.equal(result.status, 200);
  assert.ok(await waitUntil(() => logger.lines.some((line) => line.includes('POST /api/agent/chat'))), '等待请求日志落盘');

  const raw = await readDbBytes(dataDir);
  assert.equal(raw.includes(marker), false);
  assert.equal(raw.includes(CLIENT_A), false);
  assert.equal((await readReports(dataDir)).length, 0);
  assert.equal((await readRecords(dataDir)).length, 0);
  const joined = logger.lines.join('\n');
  assert.ok(joined.includes('POST /api/agent/chat'), '应记录请求行');
  assert.equal(joined.includes(marker), false, '日志不得包含对话原文');
  assert.equal(joined.includes(CLIENT_A), false, '日志不得包含 clientId');
});

test('AGENT_MODE=auto 但 LLM_* 未配置：保持脚本模式，health.features.llm=false', async (t) => {
  const { baseUrl } = await agentApp(t, { env: { AGENT_MODE: 'auto' } });
  const health = await fetchJson(`${baseUrl}/api/health`);
  assert.equal(health.body.features.llm, false);
  const result = await postJson(`${baseUrl}${CHAT_URL}`, '', message());
  assert.equal(result.status, 200);
  assert.equal(result.body.mode, 'scripted');
});