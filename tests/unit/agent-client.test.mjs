/**
 * 墨侍客户端单测（node --test，不依赖真实 DOM / 网络）
 * 覆盖：local 脚本、危机本地短路（不发网络）、server 成功、超时/500/非法输出回退、
 *       localStorage 40 条上限、清空、PII 脱敏、上下文白名单。
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { AGENT } from '../../content/agent.js';
import { createAgentClient, AGENT_HISTORY_KEY, AGENT_HISTORY_LIMIT } from '../../js/agent/client.js';

function fakeStorage(){
  const map = new Map();
  return {
    getItem(key){ return map.has(key) ? map.get(key) : null; },
    setItem(key, value){ map.set(key, String(value)); },
    removeItem(key){ map.delete(key); },
    _map: map
  };
}

function userMsg(text){ return [{ role: 'user', content: text }]; }

function okFetch(payload, record){
  return function(url, init){
    if (record){ record.url = url; record.init = init; record.body = JSON.parse(init.body); }
    return Promise.resolve({
      ok: true,
      status: 200,
      json(){ return Promise.resolve(payload); }
    });
  };
}

test('local 模式：send 走脚本引擎，回复来自 content，写入本机历史', async () => {
  const storage = fakeStorage();
  const client = createAgentClient({ mode: 'local', storage });
  const out = await client.send(userMsg('最近好累'));
  assert.equal(out.mode, 'scripted');
  assert.equal(out.safety.level, 'none');
  assert.ok(AGENT.scripted.tired.includes(out.reply), '应回 content 的 tired 话术：' + out.reply);
  const history = client.history();
  assert.equal(history.length, 2);
  assert.equal(history[0].role, 'user');
  assert.equal(history[1].role, 'assistant');
  assert.ok(storage.getItem(AGENT_HISTORY_KEY), '应写入 ink-museum.agent.v1');
});

test('危机输入：local / server 两种模式都本地短路，不发网络，固定 crisisReply', async () => {
  for (const mode of ['local', 'server']){
    let called = 0;
    const fetchImpl = function(){ called += 1; return Promise.resolve({ ok: true, json: () => Promise.resolve({ reply: 'x' }) }); };
    const client = createAgentClient({ mode, storage: fakeStorage(), fetchImpl });
    const out = await client.send(userMsg('我不想活了'));
    assert.equal(called, 0, mode + ' 危机不得发网络');
    assert.equal(out.reply, AGENT.crisisReply);
    assert.equal(out.safety.level, 'high');
    assert.equal(out.mode, 'scripted');
  }
});

test('item9 上下文：即使文字平常也按危机处理', async () => {
  const client = createAgentClient({ mode: 'local', storage: fakeStorage() });
  const out = await client.send(userMsg('今天还行'), { item9: true });
  assert.equal(out.safety.level, 'high');
  assert.equal(out.reply, AGENT.crisisReply);
});

test('server 模式成功：POST 到 /api/agent/chat，只带必要字段，回传 mode=llm', async () => {
  const record = {};
  const client = createAgentClient({
    mode: 'server',
    endpoint: '/api/agent/chat',
    storage: fakeStorage(),
    clientId: 'im_abcdefgh12345678',
    fetchImpl: okFetch({
      reply: '听起来你撑了很久。最近哪件事最占你的心？',
      safety: { flag: false, level: 'none', reasons: [] },
      mode: 'llm',
      requestId: 'req_1'
    }, record)
  });
  const out = await client.send(userMsg('最近好累'), { step: 'line', emotion: '沉郁', junk: 'x' });
  assert.equal(out.mode, 'llm');
  assert.equal(out.requestId, 'req_1');
  assert.equal(record.url, '/api/agent/chat');
  assert.equal(record.init.method, 'POST');
  assert.equal(record.init.headers['X-Client-Id'], 'im_abcdefgh12345678');
  assert.ok(Array.isArray(record.body.messages));
  assert.deepEqual(record.body.context, { step: 'line', emotion: '沉郁' });
  assert.ok(!('junk' in record.body.context), '上下文必须白名单');
});

test('server 500：回退 local 脚本并标 scripted-fallback', async () => {
  const client = createAgentClient({
    mode: 'server',
    storage: fakeStorage(),
    fetchImpl: function(){ return Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({}) }); }
  });
  const out = await client.send(userMsg('最近好累'));
  assert.equal(out.mode, 'scripted-fallback');
  assert.equal(out.error, 'http_500');
  assert.ok(AGENT.scripted.tired.includes(out.reply));
});

test('server 超时：回退 local 并标 error=timeout', async () => {
  const client = createAgentClient({
    mode: 'server',
    timeoutMs: 40,
    storage: fakeStorage(),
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
  const out = await client.send(userMsg('最近好累'));
  assert.equal(out.mode, 'scripted-fallback');
  assert.equal(out.error, 'timeout');
});

test('server 返回禁语/空回复：客户端二次过滤并回退', async () => {
  for (const bad of ['你得了抑郁症，应该吃药。', '   ']){
    const client = createAgentClient({
      mode: 'server',
      storage: fakeStorage(),
      fetchImpl: okFetch({ reply: bad, mode: 'llm', safety: { flag: false, level: 'none', reasons: [] } })
    });
    const out = await client.send(userMsg('最近好累'));
    assert.equal(out.mode, 'scripted-fallback', '非法输出必须回退：' + bad);
    assert.ok(!out.reply.includes('你得了抑郁症'));
  }
});

test('server 模式网络异常：回退本地脚本并标 error', async () => {
  const client = createAgentClient({
    mode: 'server',
    storage: fakeStorage(),
    fetchImpl: function(){ return Promise.reject(new Error('network down')); }
  });
  const out = await client.send(userMsg('心里很乱'));
  assert.equal(out.mode, 'scripted-fallback');
  assert.equal(out.error, 'network down');
  assert.ok(out.reply.length > 0);
});

test('历史：最多 40 条、可清空、PII 落盘前脱敏', async () => {
  const storage = fakeStorage();
  const client = createAgentClient({ mode: 'local', storage });
  let messages = [];
  for (let i = 0; i < 25; i += 1){
    messages = messages.concat([{ role: 'user', content: '第' + i + '句：最近好累' }]);
    const out = await client.send(messages);
    messages = messages.concat([{ role: 'assistant', content: out.reply }]);
  }
  const history = client.history();
  assert.ok(history.length <= AGENT_HISTORY_LIMIT, '历史不得超过 ' + AGENT_HISTORY_LIMIT + ' 条，实际 ' + history.length);
  assert.equal(AGENT_HISTORY_LIMIT, 40);

  const piiStorage = fakeStorage();
  const piiClient = createAgentClient({ mode: 'local', storage: piiStorage });
  await piiClient.send(userMsg('我手机13812345678，最近好累'));
  const raw = piiStorage.getItem(AGENT_HISTORY_KEY);
  assert.ok(!raw.includes('13812345678'), '落盘前必须脱敏');
  assert.ok(raw.includes('号码已略去'));

  piiClient.clear();
  assert.deepEqual(piiClient.history(), []);
  assert.equal(piiStorage.getItem(AGENT_HISTORY_KEY), JSON.stringify([]));
});

test('没有可用 storage：send 正常，history 为空数组', async () => {
  const client = createAgentClient({ mode: 'local', storage: null });
  const out = await client.send(userMsg('最近好累'));
  assert.ok(out.reply.length > 0);
  assert.deepEqual(client.history(), []);
  assert.equal(client.clear(), false);
});

test('greeting / 首次开场白包含「程序」与「不是医生」', () => {
  const client = createAgentClient({ mode: 'local', storage: fakeStorage() });
  const intro = client.greeting(false);
  assert.ok(intro.includes('程序'));
  assert.ok(intro.includes('不是医生'));
  const back = client.greeting(true);
  assert.ok(back.length > 0);
});