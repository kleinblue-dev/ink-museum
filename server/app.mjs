// 墨馆后端 · 应用组装（HTTP 服务 + v1/v2 路由 + 限流 + 静态托管）
// 设计：createApp() 可注入配置（测试用临时 DATA_DIR + 端口 0）；index.mjs 负责 CLI 与环境变量。
// v2：SQLite 存储（server/db.mjs + store.mjs）、报告/历史/导出/删除/管理/墨侍路由（routes-v2.mjs）。
import http from 'node:http';
import crypto from 'node:crypto';
import { resolveConfig, SERVER_VERSION } from './config.mjs';
import { content, contentVersion, sceneIdSet } from './content.mjs';
import {
  HttpError,
  sendError,
  sendJson,
  sendUnknownError,
  readJsonBody,
  readRequestId,
  clientIp
} from './http-util.mjs';
import { applySecurityHeaders } from './security.mjs';
import { createRateLimiter, createNoopLimiter } from './ratelimit.mjs';
import { openStore, toPublicRecord, toDetailRecord, imageUrlFor, imageTypeOf } from './store.mjs';
import { createStaticHandler } from './static.mjs';
import { sha256Hex, isWebpMagic, isPngMagic } from './media.mjs';
import { validateScrollPayload, payloadFingerprint } from './validate.mjs';
import { createV2Routes } from './routes-v2.mjs';
import { loadAgentService, createAgentBridge } from './agent-bridge.mjs';

const ID_PATTERN = /^[A-Za-z0-9-]{4,80}$/;
const IDEM_HASH_PREFIX = 'idem:';
const IMAGE_ROUTE = /^\/api\/scrolls\/([^/]+)\/image\.(webp|png)$/;
const DETAIL_ROUTE = /^\/api\/scrolls\/([^/]+)$/;

export { clientIp };

export function buildDisplayUrl(host, port) {
  let displayHost = host;
  if (host === '0.0.0.0') displayHost = '127.0.0.1';
  else if (host === '::' || host === '::0') displayHost = '[::1]';
  else if (host.includes(':') && !host.startsWith('[')) displayHost = `[${host}]`;
  return `http://${displayHost}:${port}`;
}

function parseListLimit(raw, config) {
  if (raw === null || raw === '') return config.defaultListLimit;
  if (!/^\d+$/.test(raw)) throw new HttpError(400, 'invalid_limit', 'limit 必须是正整数');
  const limit = Number(raw);
  if (!Number.isInteger(limit) || limit < 1) throw new HttpError(400, 'invalid_limit', 'limit 必须是正整数');
  return Math.min(limit, config.maxListLimit);
}

function encodeCursor(offset) {
  return Buffer.from(`o:${offset}`, 'utf8').toString('base64url');
}

function decodeCursor(raw) {
  if (raw === null || raw === '') return 0;
  let text = '';
  try {
    text = Buffer.from(raw, 'base64url').toString('utf8');
  } catch {
    text = '';
  }
  const match = /^o:(\d{1,9})$/.exec(text);
  if (!match) throw new HttpError(400, 'invalid_cursor', 'cursor 无效（应使用上一次返回的 nextCursor）');
  return Number(match[1]);
}

function decodeIdSegment(raw) {
  let decoded;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return null;
  }
  if (!ID_PATTERN.test(decoded)) return null;
  return decoded;
}

/**
 * 创建应用（不监听）。测试与 CLI 共用。
 * @param {{env?: Record<string,string|undefined>, argv?: string[], now?: () => number, logger?: Console,
 *          agentService?: {mode?: string, chat: Function}|null, agentLoaded?: boolean} & Record<string, unknown>} [options]
 */
export async function createApp(options = {}) {
  const {
    env = process.env,
    argv = [],
    now = () => Date.now(),
    logger = console,
    agentService = null,
    agentLoaded = false,
    ...configOverrides
  } = options ?? {};
  const config = resolveConfig({ env, argv, overrides: configOverrides });
  const store = await openStore({ dataDir: config.dataDir, logger, now, pepper: config.clientHashPepper });
  store.setMeta('schema_version', '2.0.0');
  store.setMeta('content_version', contentVersion);
  store.setMeta('app_version', SERVER_VERSION);
  if (!store.getMeta('db_created_at')) store.setMeta('db_created_at', new Date(now()).toISOString());

  const limiters = {
    save: config.rateLimitEnabled ? createRateLimiter({ ...config.saveLimit, name: 'save' }) : createNoopLimiter('save'),
    read: config.rateLimitEnabled ? createRateLimiter({ ...config.readLimit, name: 'read' }) : createNoopLimiter('read'),
    report: config.rateLimitEnabled ? createRateLimiter({ ...config.reportLimit, name: 'report' }) : createNoopLimiter('report'),
    agent: config.rateLimitEnabled ? createRateLimiter({ ...config.agentLimit, name: 'agent' }) : createNoopLimiter('agent')
  };

  let agentBridge;
  if (agentService && typeof agentService.chat === 'function') {
    agentBridge = createAgentBridge({ config, logger, service: agentService, loaded: agentLoaded });
  } else {
    const loaded = await loadAgentService({ config, logger, env });
    agentBridge = createAgentBridge({ config, logger, service: loaded.service, loaded: loaded.loaded });
  }

  const v2 = createV2Routes({ config, store, limiters, logger, now, agent: agentBridge });

  const serveStatic = config.noStatic
    ? null
    : createStaticHandler({ publicDir: config.publicDir, content, logger });
  /** @type {Map<string, Promise<any>>} 同 key 并发请求合流 */
  const inflight = new Map();
  let boundPort = null;

  const currentNow = () => now();
  const createdAtNow = () => new Date(currentNow()).toISOString();

  function methodNotAllowed(req, res, allow) {
    sendError(req, res, 405, 'method_not_allowed', '不支持的请求方法', { Allow: allow.join(', ') });
  }

  function rateLimited(req, res, gate) {
    sendError(req, res, 429, 'rate_limited', `请求太频繁，请 ${gate.retryAfterSec} 秒后再试`, {
      'Retry-After': String(gate.retryAfterSec)
    });
  }

  function passSaveLimit(req, res) {
    const gate = limiters.save.consume(clientIp(req, config.trustProxy), currentNow());
    if (!gate.allowed) {
      rateLimited(req, res, gate);
      return false;
    }
    return true;
  }

  function passReadLimit(req, res) {
    const gate = limiters.read.consume(clientIp(req, config.trustProxy), currentNow());
    if (!gate.allowed) {
      rateLimited(req, res, gate);
      return false;
    }
    return true;
  }

  function healthPayload() {
    return {
      ok: true,
      version: contentVersion,
      mode: 'server',
      serverVersion: SERVER_VERSION,
      contentVersion,
      db: 'sqlite',
      features: {
        static: !config.noStatic,
        rateLimit: config.rateLimitEnabled,
        reports: true,
        agent: true,
        llm: agentBridge.llmEnabled,
        admin: Boolean(config.adminToken)
      },
      time: createdAtNow()
    };
  }

  function createdPayload(record) {
    const imageUrl = imageUrlFor(record);
    return {
      id: record.id,
      imageUrl,
      thumbUrl: imageUrl,
      createdAt: record.createdAt,
      sceneId: record.sceneId,
      mood: record.mood ?? null
    };
  }

  function scrollFingerprint(record) {
    return payloadFingerprint(
      {
        schemaVersion: record.schemaVersion,
        clientHash: record.clientHash,
        sceneId: record.sceneId,
        mood: record.mood,
        pre: record.pre,
        post: record.post,
        ink: record.ink,
        image: { sha256: record.image?.sha256 ?? '' }
      },
      record.clientHash
    );
  }

  function replayScroll(req, res, record, fingerprint) {
    if (scrollFingerprint(record) !== fingerprint) {
      throw new HttpError(409, 'idempotency_conflict', '同一 Idempotency-Key 提交了不同内容');
    }
    sendJson(req, res, 200, createdPayload(record), { headers: { 'Idempotent-Replay': 'true' } });
  }

  function buildRecord(normalized, { idemHash, fingerprint, clientHash }) {
    const id = crypto.randomUUID();
    return {
      id,
      schemaVersion: normalized.schemaVersion,
      contentVersion,
      serverVersion: SERVER_VERSION,
      clientHash, // 只存 sha256(pepper+clientId) 前 32 hex；数据库不存原始 clientId
      sceneId: normalized.sceneId,
      mood: normalized.mood,
      pre: normalized.pre,
      post: normalized.post,
      ink: normalized.ink,
      image: {
        file: `${id}.${normalized.image.type}`,
        type: normalized.image.type,
        mime: normalized.image.mime,
        bytes: normalized.image.bytes,
        sha256: normalized.image.sha256
      },
      idemHash,
      fingerprint,
      reportId: null,
      consentStore: true,
      createdAt: createdAtNow()
    };
  }

  async function handleCreate(req, res) {
    const rawKey = req.headers['idempotency-key'];
    const idemKey = Array.isArray(rawKey) ? rawKey[0] : rawKey;
    if (typeof idemKey !== 'string' || idemKey.trim().length === 0) {
      throw new HttpError(400, 'missing_idempotency_key', '缺少 Idempotency-Key 请求头');
    }
    if (idemKey.length > 200) {
      throw new HttpError(400, 'invalid_idempotency_key', 'Idempotency-Key 最长 200 字符');
    }
    const body = await readJsonBody(req, { limit: config.maxBodyBytes });
    const normalized = validateScrollPayload(body, {
      maxImageBytes: config.maxImageBytes,
      maxInkValue: config.maxInkValue,
      maxNestedDepth: config.maxNestedDepth
    });
    const clientHash = store.clientHashOf(normalized.clientId);
    const idemHash = sha256Hex(`${IDEM_HASH_PREFIX}${idemKey}`);
    const fingerprint = payloadFingerprint(
      {
        schemaVersion: normalized.schemaVersion,
        clientHash,
        sceneId: normalized.sceneId,
        mood: normalized.mood,
        pre: normalized.pre,
        post: normalized.post,
        ink: normalized.ink,
        image: { sha256: normalized.image.sha256 }
      },
      clientHash
    );

    const existing = store.findByIdem(idemHash);
    if (existing) {
      replayScroll(req, res, existing, fingerprint);
      return;
    }
    const pending = inflight.get(idemHash);
    if (pending) {
      const record = await pending;
      replayScroll(req, res, record, fingerprint);
      return;
    }

    const record = buildRecord(normalized, { idemHash, fingerprint, clientHash });
    const task = store.save({ record, imageBuffer: normalized.image.buffer });
    inflight.set(idemHash, task);
    let saved;
    try {
      saved = await task;
    } finally {
      inflight.delete(idemHash);
    }
    sendJson(req, res, 201, createdPayload(saved));
  }

  function handleList(req, res, url) {
    const sceneRaw = url.searchParams.get('scene');
    let sceneId = null;
    if (sceneRaw !== null && sceneRaw !== '') {
      if (!sceneIdSet.has(sceneRaw)) throw new HttpError(400, 'invalid_scene', 'scene 不在 content.scenes 中');
      sceneId = sceneRaw;
    }
    const limit = parseListLimit(url.searchParams.get('limit'), config);
    const offset = decodeCursor(url.searchParams.get('cursor'));
    const page = store.list({ limit, sceneId, offset });
    sendJson(req, res, 200, {
      items: page.items.map(toPublicRecord),
      total: page.total,
      nextCursor: page.nextOffset === null ? null : encodeCursor(page.nextOffset)
    });
  }

  function handleDetail(req, res, rawId) {
    const id = decodeIdSegment(rawId);
    const record = id === null ? undefined : store.get(id);
    if (!record) throw new HttpError(404, 'scroll_not_found', '画卷不存在');
    sendJson(req, res, 200, toDetailRecord(record));
  }

  async function handleImage(req, res, rawId, requestedType) {
    const id = decodeIdSegment(rawId);
    const record = id === null ? undefined : store.get(id);
    if (!record) throw new HttpError(404, 'scroll_not_found', '画卷不存在');
    if (requestedType !== imageTypeOf(record)) {
      throw new HttpError(404, 'image_not_found', '画卷图片不存在（URL 扩展名与图片实际类型不一致）');
    }
    const buffer = await store.readImage(record.id);
    if (!buffer) throw new HttpError(404, 'image_not_found', '画卷图片不存在');
    const mime = typeof record.image?.mime === 'string'
      ? record.image.mime
      : isWebpMagic(buffer) ? 'image/webp' : isPngMagic(buffer) ? 'image/png' : 'application/octet-stream';
    const etag = typeof record.image?.sha256 === 'string' && record.image.sha256.length > 0
      ? `"${record.image.sha256.slice(0, 32)}"`
      : null;
    if (etag !== null && req.headers['if-none-match'] === etag) {
      res.statusCode = 304;
      res.setHeader('ETag', etag);
      res.end();
      return;
    }
    res.statusCode = 200;
    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader('Cache-Control', 'public, max-age=3600');
    if (etag !== null) res.setHeader('ETag', etag);
    if (req.method === 'HEAD') res.end();
    else res.end(buffer);
  }

  async function handleRequest(req, res) {
    applySecurityHeaders(res);
    let url;
    try {
      url = new URL(req.url ?? '/', 'http://localhost');
    } catch {
      sendError(req, res, 400, 'bad_request', '无法解析请求 URL');
      return;
    }
    const pathname = url.pathname;
    const method = req.method === 'HEAD' ? 'GET' : req.method;
    const requestId = readRequestId(req);
    req.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);
    const startedAt = Date.now();
    res.on('finish', () => {
      // 日志脱敏：只记方法/路径/状态/时长/请求 ID，绝不记 body、clientId、note
      if (pathname.startsWith('/api/')) {
        logger?.info?.(`[ink-museum] ${req.method} ${pathname} ${res.statusCode} ${Date.now() - startedAt}ms rid=${requestId}`);
      }
    });

    try {
      if (pathname === '/api/health') {
        if (method !== 'GET') return methodNotAllowed(req, res, ['GET', 'HEAD']);
        return sendJson(req, res, 200, healthPayload());
      }
      if (pathname === '/api/content') {
        if (method !== 'GET') return methodNotAllowed(req, res, ['GET', 'HEAD']);
        if (!passReadLimit(req, res)) return;
        return sendJson(req, res, 200, content, { cacheControl: 'no-cache' });
      }
      if (pathname === '/api/stats') {
        if (method !== 'GET') return methodNotAllowed(req, res, ['GET', 'HEAD']);
        if (!passReadLimit(req, res)) return;
        const stats = store.stats();
        return sendJson(req, res, 200, {
          ...stats,
          contentVersion,
          generatedAt: createdAtNow()
        });
      }
      if (pathname === '/api/scrolls') {
        if (method === 'POST') {
          if (!passSaveLimit(req, res)) return;
          return await handleCreate(req, res);
        }
        if (method === 'GET') {
          if (!passReadLimit(req, res)) return;
          return handleList(req, res, url);
        }
        return methodNotAllowed(req, res, ['GET', 'HEAD', 'POST']);
      }
      const imageMatch = IMAGE_ROUTE.exec(pathname);
      if (imageMatch) {
        if (method !== 'GET') return methodNotAllowed(req, res, ['GET', 'HEAD']);
        if (!passReadLimit(req, res)) return;
        return await handleImage(req, res, imageMatch[1], imageMatch[2]);
      }
      const detailMatch = DETAIL_ROUTE.exec(pathname);
      if (detailMatch) {
        if (method !== 'GET') return methodNotAllowed(req, res, ['GET', 'HEAD']);
        if (!passReadLimit(req, res)) return;
        return handleDetail(req, res, detailMatch[1]);
      }
      // v2 路由（报告/历史/导出/删除/墨侍/管理端）
      if (await v2.handle(req, res, url, method)) return;
      if (pathname === '/api' || pathname.startsWith('/api/')) {
        return sendError(req, res, 404, 'not_found', '没有这个接口');
      }
      if (serveStatic === null) {
        return sendError(req, res, 404, 'static_disabled', '静态托管已禁用（--no-static）');
      }
      return await serveStatic(req, res, pathname);
    } catch (error) {
      if (error instanceof HttpError) {
        sendError(req, res, error.status, error.code, error.message, error.headers ?? {});
        return;
      }
      sendUnknownError(req, res, error, logger);
    }
  }

  const server = http.createServer((req, res) => {
    handleRequest(req, res).catch((error) => sendUnknownError(req, res, error, logger));
  });
  server.on('clientError', (error, socket) => {
    if (!socket.writable || socket.writableEnded) {
      socket.destroy?.();
      return;
    }
    socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: 11\r\n\r\nBad Request');
  });
  server.requestTimeout = 120000;
  server.headersTimeout = 30000;

  async function listen() {
    if (server.listening) {
      const address = server.address();
      boundPort = typeof address === 'object' && address !== null ? address.port : config.port;
      return { port: boundPort, url: buildDisplayUrl(config.host, boundPort) };
    }
    await new Promise((resolve, reject) => {
      const onError = (error) => {
        server.off('listening', onListening);
        reject(error);
      };
      const onListening = () => {
        server.off('error', onError);
        resolve();
      };
      server.once('error', onError);
      server.once('listening', onListening);
      try {
        server.listen(config.port, config.host);
      } catch (error) {
        reject(error);
      }
    });
    const address = server.address();
    boundPort = typeof address === 'object' && address !== null ? address.port : config.port;
    return { port: boundPort, url: buildDisplayUrl(config.host, boundPort) };
  }

  async function close() {
    if (server.listening) {
      await new Promise((resolve) => {
        let done = false;
        const timer = setTimeout(() => {
          try {
            server.closeAllConnections?.();
          } catch {
            /* ignore */
          }
          finish();
        }, Math.min(config.shutdownTimeoutMs, 2000));
        timer.unref?.();
        function finish() {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve();
        }
        server.close(() => finish());
        server.closeIdleConnections?.();
      });
    }
    await store.flush();
    await store.close();
  }

  return {
    server,
    config,
    content,
    store,
    limiters,
    agent: agentBridge,
    listen,
    close,
    get port() {
      const address = server.address();
      return typeof address === 'object' && address !== null ? address.port : boundPort ?? config.port;
    },
    get url() {
      const address = server.address();
      const port = typeof address === 'object' && address !== null ? address.port : config.port;
      return buildDisplayUrl(config.host, port);
    },
    get address() {
      return server.address();
    }
  };
}

/** 创建 + 监听（CLI 与测试共用） */
export async function startServer(options = {}) {
  const app = await createApp(options);
  try {
    await app.listen();
  } catch (error) {
    await app.close();
    throw error;
  }
  return app;
}