// 墨馆后端 · HTTP 工具（JSON 响应 / 错误体 / 请求体读取 / 附件下载 / HttpError）
import crypto from 'node:crypto';

export class HttpError extends Error {
  /**
   * @param {number} status
   * @param {string} code
   * @param {string} message
   * @param {{headers?: Record<string,string>, cause?: unknown}} [options]
   */
  constructor(status, code, message, options = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'HttpError';
    this.status = Number.isInteger(status) ? status : 500;
    this.code = code || 'error';
    this.headers = options.headers ?? null;
  }
}

const NO_STORE = 'no-store';
const HARD_BODY_CAP_FACTOR = 8;

/**
 * 发送 JSON。API 默认 no-store（馆藏随时可能变化）。
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 */
export function sendJson(req, res, status, payload, options = {}) {
  if (res.writableEnded) return;
  const { headers = {}, cacheControl = NO_STORE } = options;
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Length', String(body.length));
  res.setHeader('Cache-Control', cacheControl);
  for (const [key, value] of Object.entries(headers)) {
    if (value !== undefined && value !== null) res.setHeader(key, String(value));
  }
  if (req && req.method === 'HEAD') {
    res.end();
    return;
  }
  res.end(body);
}

/** 统一错误体：{ error: { code, message } }，绝不包含堆栈 */
export function sendError(req, res, status, code, message, headers = {}) {
  if (res && !res.writableEnded) res.__errorCode = code;
  sendJson(req, res, status, { error: { code, message } }, { headers });
}

/** 统一分页游标：把 offset 编为 o:<offset> 的 base64url */
export function encodeCursor(offset) {
  return Buffer.from(`o:${offset}`, 'utf8').toString('base64url');
}

/** 解析游标；空值视为 0，非法值抛 400 invalid_cursor */
export function decodeCursor(raw) {
  if (raw === null || raw === undefined || raw === '') return 0;
  let text = '';
  try {
    text = Buffer.from(String(raw), 'base64url').toString('utf8');
  } catch {
    text = '';
  }
  const match = /^o:(\d{1,9})$/.exec(text);
  if (!match) throw new HttpError(400, 'invalid_cursor', 'cursor 无效（应使用上一次返回的 nextCursor）');
  return Number(match[1]);
}

/** limit 解析：缺省 fallback，正整数，超过 max 截断 */
export function parseLimitParam(raw, fallback, max) {
  if (raw === null || raw === undefined || raw === '') return fallback;
  if (!/^\d+$/.test(String(raw))) throw new HttpError(400, 'invalid_limit', 'limit 必须是正整数');
  const limit = Number(raw);
  if (!Number.isInteger(limit) || limit < 1) throw new HttpError(400, 'invalid_limit', 'limit 必须是正整数');
  return Math.min(limit, max);
}

/** 把任意异常映射为安全响应；未预期异常返回 500 且不泄漏细节 */
export function sendUnknownError(req, res, error, logger = console) {
  const detail = error && typeof error === 'object' ? error.stack ?? String(error) : String(error);
  if (res && !res.writableEnded) res.__errorStack = detail;
  if (res.headersSent || res.writableEnded) {
    // 仅在无法再统一 sendError（头已发/连接结束）时直接记录，避免漏日志
    logger?.error?.({ event: 'http.error', status: 500, code: 'internal_error', stack: detail, rid: req?.requestId ?? null });
    res.destroy?.();
    return;
  }
  sendError(req, res, 500, 'internal_error', '服务器内部错误');
}

/**
 * 发附件下载（导出用）。filename 仅用于 Content-Disposition，已做 CR/LF 清洗。
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {{status?: number, body: Buffer|Uint8Array|string, contentType: string, filename: string, headers?: Record<string,string>}} options
 */
export function sendAttachment(req, res, options) {
  if (res.writableEnded) return;
  const { status = 200, body, contentType, filename, headers = {} } = options;
  const buffer = Buffer.isBuffer(body) ? body : Buffer.from(body, 'utf8');
  const safeName = String(filename).replace(/[\r\n"\\/]/g, '_').slice(0, 160) || 'download';
  const asciiName = safeName.replace(/[^\x20-\x7e]/g, '_');
  res.statusCode = status;
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Length', String(buffer.length));
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(safeName)}`
  );
  for (const [key, value] of Object.entries(headers)) {
    if (value !== undefined && value !== null) res.setHeader(key, String(value));
  }
  if (req && req.method === 'HEAD') {
    res.end();
    return;
  }
  res.end(buffer);
}

export function stripBom(text) {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/**
 * 读取请求体；超过 limit 后继续排空连接，再返回 413（避免客户端 socket 重置）。
 * @param {import('node:http').IncomingMessage} req
 * @param {number} limit
 */
export async function readBody(req, limit) {
  const hardCap = limit * HARD_BODY_CAP_FACTOR;
  const chunks = [];
  let total = 0;
  let overflow = false;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > hardCap) {
      req.destroy();
      throw new HttpError(413, 'payload_too_large', '请求体过大');
    }
    if (total > limit) {
      overflow = true;
      chunks.length = 0;
      continue;
    }
    chunks.push(chunk);
  }
  if (overflow) throw new HttpError(413, 'payload_too_large', `请求体上限 ${Math.round(limit / 1024)}KB`);
  if (total === 0) throw new HttpError(400, 'invalid_body', '请求体为空');
  return Buffer.concat(chunks, total);
}

/**
 * 读取并解析 JSON body（强制 application/json）。
 * 错误码：unsupported_media_type / payload_too_large / invalid_body / invalid_json
 * @param {import('node:http').IncomingMessage} req
 * @param {{limit: number}} options
 */
export async function readJsonBody(req, { limit }) {
  const mediaType = String(req.headers['content-type'] ?? '').split(';', 1)[0].trim().toLowerCase();
  if (mediaType !== 'application/json') {
    throw new HttpError(415, 'unsupported_media_type', 'Content-Type 必须是 application/json');
  }
  const raw = await readBody(req, limit);
  try {
    return JSON.parse(stripBom(raw.toString('utf8')));
  } catch {
    throw new HttpError(400, 'invalid_json', '请求体不是合法 JSON');
  }
}

/**
 * 校验请求头里的 clientId；缺失/格式错 → 400 invalid_client_id。
 * @param {import('node:http').IncomingMessage} req
 * @param {{required?: boolean, pattern: RegExp}} options
 */
export function readClientIdHeader(req, { required = true, pattern } = {}) {
  const raw = req.headers['x-client-id'];
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== 'string' || value.trim().length === 0) {
    if (!required) return null;
    throw new HttpError(400, 'invalid_client_id', '缺少 X-Client-Id 请求头（im_[a-z0-9]{8,32}）');
  }
  const text = value.trim();
  if (!pattern.test(text)) throw new HttpError(400, 'invalid_client_id', 'X-Client-Id 必须匹配 im_[a-z0-9]{8,32}');
  return text;
}

/** 请求 ID：接受客户端传入的合规值（8–128 安全字符），否则生成 UUID */
export function readRequestId(req) {
  const raw = req.headers['x-request-id'];
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value === 'string' && /^[A-Za-z0-9._:-]{8,128}$/.test(value.trim())) return value.trim();
  return crypto.randomUUID();
}
/**
 * 默认取 socket IP；仅 TRUST_PROXY=1 时信任 x-forwarded-for 第一跳。
 * @param {import('node:http').IncomingMessage} req
 * @param {boolean} trustProxy
 */
export function clientIp(req, trustProxy) {
  if (trustProxy) {
    const forwarded = req.headers['x-forwarded-for'];
    const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
    if (typeof raw === 'string' && raw.trim().length > 0) {
      const first = raw.split(',')[0].trim();
      if (first.length > 0) return first.slice(0, 100);
    }
  }
  const socketAddress = req.socket?.remoteAddress ?? 'unknown';
  return socketAddress.startsWith('::ffff:') ? socketAddress.slice(7) : socketAddress;
}