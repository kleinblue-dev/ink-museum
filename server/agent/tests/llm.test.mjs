/**
 * server/agent/llm.mjs 单测：只测 HTTP 适配层（零网络、零 npm 依赖）。
 * 跑法：node --test server/agent/tests/
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  chatCompletion,
  chatCompletionsUrl,
  ollamaChatUrl,
  ollamaChat,
  normalizeBaseUrl,
  buildRequestHeaders,
  extractCompletionContent,
  AgentLlmError
} from '../llm.mjs';

function okResponse(payload){
  return {
    ok: true,
    status: 200,
    json(){ return Promise.resolve(payload); }
  };
}

test('normalizeBaseUrl：只接受 http(s)，去掉结尾斜杠', () => {
  assert.equal(normalizeBaseUrl('http://127.0.0.1:11434/v1'), 'http://127.0.0.1:11434/v1');
  assert.equal(normalizeBaseUrl('https://api.example.com/v1/'), 'https://api.example.com/v1');
  assert.equal(normalizeBaseUrl('ftp://x'), '');
  assert.equal(normalizeBaseUrl('  '), '');
  assert.equal(normalizeBaseUrl(null), '');
});

test('chatCompletionsUrl：自动补 /chat/completions，已带则不重复', () => {
  assert.equal(chatCompletionsUrl('http://127.0.0.1:11434/v1'), 'http://127.0.0.1:11434/v1/chat/completions');
  assert.equal(chatCompletionsUrl('http://x/v1/chat/completions'), 'http://x/v1/chat/completions');
  assert.equal(chatCompletionsUrl('bad'), '');
});

test('buildRequestHeaders：有 key 才带 Authorization', () => {
  assert.equal(buildRequestHeaders('').Authorization, undefined);
  assert.equal(buildRequestHeaders('sk-test').Authorization, 'Bearer sk-test');
  assert.equal(buildRequestHeaders('sk-test')['Content-Type'], 'application/json');
});

test('extractCompletionContent：只认 choices[0].message.content', () => {
  assert.equal(extractCompletionContent({ choices: [{ message: { content: '你好' } }] }), '你好');
  assert.equal(extractCompletionContent({ choices: [] }), '');
  assert.equal(extractCompletionContent(null), '');
});

test('chatCompletion：成功路径（URL/头/体正确，返回 content）', async () => {
  const record = {};
  const fakeFetch = function(url, init){
    record.url = url;
    record.headers = init.headers;
    record.body = JSON.parse(init.body);
    return Promise.resolve(okResponse({
      model: 'qwen3.5:9b',
      choices: [{ message: { content: '听起来你有点累。最近睡得怎么样？' } }],
      usage: { total_tokens: 42 }
    }));
  };
  const out = await chatCompletion({
    baseUrl: 'http://127.0.0.1:11434/v1',
    apiKey: 'sk-local',
    model: 'qwen3.5:9b',
    messages: [{ role: 'user', content: '我有点累' }],
    fetchImpl: fakeFetch
  });
  assert.equal(out.content, '听起来你有点累。最近睡得怎么样？');
  assert.equal(out.model, 'qwen3.5:9b');
  assert.deepEqual(out.usage, { total_tokens: 42 });
  assert.equal(record.url, 'http://127.0.0.1:11434/v1/chat/completions');
  assert.equal(record.headers.Authorization, 'Bearer sk-local');
  assert.equal(record.body.model, 'qwen3.5:9b');
  assert.equal(record.body.stream, false);
  assert.equal(record.body.messages.length, 1);
});

test('chatCompletion：HTTP 500/401 → AgentLlmError http_*', async () => {
  for (const status of [500, 401]){
    await assert.rejects(
      () => chatCompletion({
        baseUrl: 'http://x/v1',
        model: 'm',
        messages: [{ role: 'user', content: 'hi' }],
        fetchImpl: () => Promise.resolve({ ok: false, status: status })
      }),
      (err) => err instanceof AgentLlmError && err.code === 'http_' + status
    );
  }
});

test('chatCompletion：坏 JSON / 空内容 / 网络错误 / 超时 都有明确 code', async () => {
  await assert.rejects(
    () => chatCompletion({ baseUrl: 'http://x/v1', model: 'm', messages: [{ role: 'user', content: 'hi' }],
      fetchImpl: () => Promise.resolve({ ok: true, json: () => Promise.reject(new Error('bad')) }) }),
    (err) => err.code === 'bad_json'
  );
  await assert.rejects(
    () => chatCompletion({ baseUrl: 'http://x/v1', model: 'm', messages: [{ role: 'user', content: 'hi' }],
      fetchImpl: () => Promise.resolve(okResponse({ choices: [{ message: { content: '   ' } }] })) }),
    (err) => err.code === 'empty_content'
  );
  await assert.rejects(
    () => chatCompletion({ baseUrl: 'http://x/v1', model: 'm', messages: [{ role: 'user', content: 'hi' }],
      fetchImpl: () => Promise.reject(new Error('ECONNREFUSED')) }),
    (err) => err.code === 'network'
  );

});

test('chatCompletion：AbortSignal 超时 → timeout', async () => {
  const fakeFetch = function(url, init){
    return new Promise(function(resolve, reject){
      if (init.signal && init.signal.addEventListener){
        init.signal.addEventListener('abort', function(){
          const err = new Error('aborted');
          err.name = 'AbortError';
          reject(err);
        });
      }
    });
  };
  await assert.rejects(
    () => chatCompletion({
      baseUrl: 'http://x/v1', model: 'm', messages: [{ role: 'user', content: 'hi' }],
      timeoutMs: 30, fetchImpl: fakeFetch
    }),
    (err) => err.code === 'timeout'
  );
});

test('chatCompletion：配置非法直接抛 invalid_config / invalid_messages', async () => {
  await assert.rejects(
    () => chatCompletion({ baseUrl: 'bad', model: 'm', messages: [{ role: 'user', content: 'hi' }], fetchImpl: () => {} }),
    (err) => err.code === 'invalid_config'
  );
  await assert.rejects(
    () => chatCompletion({ baseUrl: 'http://x/v1', model: '', messages: [{ role: 'user', content: 'hi' }], fetchImpl: () => {} }),
    (err) => err.code === 'invalid_config'
  );
  await assert.rejects(
    () => chatCompletion({ baseUrl: 'http://x/v1', model: 'm', messages: [], fetchImpl: () => {} }),
    (err) => err.code === 'invalid_messages'
  );
});

test('ollamaChatUrl：/v1 前缀与裸地址都归一到 /api/chat', () => {
  assert.equal(ollamaChatUrl('http://127.0.0.1:11434/v1'), 'http://127.0.0.1:11434/api/chat');
  assert.equal(ollamaChatUrl('http://127.0.0.1:11434'), 'http://127.0.0.1:11434/api/chat');
  assert.equal(ollamaChatUrl('http://127.0.0.1:11434/api/chat'), 'http://127.0.0.1:11434/api/chat');
  assert.equal(ollamaChatUrl('bad'), '');
});

test('ollamaChat：think:false + num_predict，解析 message.content 与 usage', async () => {
  const record = {};
  const fakeFetch = function(url, init){
    record.url = url;
    record.body = JSON.parse(init.body);
    return Promise.resolve({
      ok: true,
      status: 200,
      json(){ return Promise.resolve({
        model: 'qwen3.5:9b',
        message: { role: 'assistant', content: '听起来你撑了很久。最近哪件事最占你的心？', thinking: '' },
        eval_count: 29,
        prompt_eval_count: 41
      }); }
    });
  };
  const out = await ollamaChat({
    baseUrl: 'http://127.0.0.1:11434/v1',
    model: 'qwen3.5:9b',
    messages: [{ role: 'user', content: '我最近睡不好' }],
    maxTokens: 120,
    think: false,
    fetchImpl: fakeFetch
  });
  assert.equal(out.content, '听起来你撑了很久。最近哪件事最占你的心？');
  assert.equal(out.usage.total_tokens, 70);
  assert.equal(record.url, 'http://127.0.0.1:11434/api/chat');
  assert.equal(record.body.think, false);
  assert.equal(record.body.stream, false);
  assert.equal(record.body.options.num_predict, 120);
  assert.ok(!('api_key' in record.body));
});

test('ollamaChat：500 / 空 content / 超时 都有明确 code', async () => {
  await assert.rejects(
    () => ollamaChat({ baseUrl: 'http://x', model: 'm', messages: [{ role: 'user', content: 'hi' }],
      fetchImpl: () => Promise.resolve({ ok: false, status: 500 }) }),
    (err) => err.code === 'http_500'
  );
  await assert.rejects(
    () => ollamaChat({ baseUrl: 'http://x', model: 'm', messages: [{ role: 'user', content: 'hi' }],
      fetchImpl: () => Promise.resolve({ ok: true, json: () => Promise.resolve({ message: { content: '  ' } }) }) }),
    (err) => err.code === 'empty_content'
  );
  await assert.rejects(
    () => ollamaChat({
      baseUrl: 'http://x', model: 'm', messages: [{ role: 'user', content: 'hi' }], timeoutMs: 30,
      fetchImpl: (url, init) => new Promise((resolve, reject) => {
        if (init.signal && init.signal.addEventListener){
          init.signal.addEventListener('abort', () => {
            const err = new Error('aborted');
            err.name = 'AbortError';
            reject(err);
          });
        }
      })
    }),
    (err) => err.code === 'timeout'
  );
});
