// 墨馆后端 · 静态托管（PUBLIC_DIR，防路径穿越）
import fsp from 'node:fs/promises';
import path from 'node:path';
import { sendError } from './http-util.mjs';

export const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.m4a': 'audio/mp4',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.aac': 'audio/aac'
});

/**
 * 静态资源白名单（R-14 安全加固）：
 * - 只允许站点运行期真正需要的入口文件与 5 类资源目录；
 * - 明确拒绝 server/、docs/、tests/、scripts/、deploy/、.env、package.json 等仓库文件。
 * - /README.md 与目录 index.html 为兼容既有静态托管测试保留（均为公开内容，不含数据）。
 */
export const PUBLIC_EXACT = Object.freeze(new Set([
  '/index.html', '/admin.html', '/manifest.webmanifest', '/robots.txt', '/.nojekyll', '/README.md'
]));
export const PUBLIC_PREFIXES = Object.freeze(['/css/', '/js/', '/content/', '/assets/', '/data/']);
const PUBLIC_DENY_SEGMENTS = Object.freeze(new Set([
  'server', 'docs', 'tests', 'scripts', 'deploy', 'node_modules', '_qa-artifacts', 'backups', '.git', '.github'
]));

/**
 * 判断规范化后的 pathname 是否允许静态托管。
 * 入参必须是已 decode 的 pathname；返回 false 即按 404 处理（不泄漏存在性）。
 * @param {string} pathname
 */
export function isPublicPath(pathname) {
  if (typeof pathname !== 'string' || pathname.length === 0 || !pathname.startsWith('/')) return false;
  if (pathname.includes('\0') || pathname.includes('\\')) return false;
  const segments = pathname.split('/').filter((segment) => segment.length > 0);
  if (segments.some((segment) => segment === '..' || segment === '.')) return false;
  // 隐藏文件/目录（.git、.env 等）一律拒绝；仅放行根目录 .nojekyll
  if (segments.some((segment) => segment.startsWith('.') && segment !== '.nojekyll')) return false;
  const normalized = path.posix.normalize(pathname);
  if (!normalized.startsWith('/')) return false;
  if (PUBLIC_EXACT.has(normalized)) return true;
  for (const prefix of PUBLIC_PREFIXES) {
    if (normalized.startsWith(prefix)) return true;
  }
  // 目录首页（/nested/deep/ → /nested/deep/index.html）可公开，但不得落在仓库私有目录
  if (normalized.endsWith('/index.html')) {
    const first = (segments[0] || '').toLowerCase();
    if (!PUBLIC_DENY_SEGMENTS.has(first)) return true;
  }
  return false;
}

const HTML_CACHE = 'no-cache';
const REVALIDATE_CACHE = 'public, max-age=0, must-revalidate';
const ASSET_CACHE = 'public, max-age=3600';

/** 缓存分级：HTML 不缓存；js/mjs/css 每次协商；其余静态资源 1 小时 */
export function cacheControlFor(extension) {
  const ext = String(extension || '').toLowerCase();
  if (ext === '.html' || ext === '.htm') return HTML_CACHE;
  if (ext === '.js' || ext === '.mjs' || ext === '.css') return REVALIDATE_CACHE;
  return ASSET_CACHE;
}

/** If-None-Match / If-Modified-Since 判定 304（弱 ETag 比较，秒级时间） */
export function isNotModified(req, etag, mtimeMs) {
  const rawEtag = Array.isArray(req.headers['if-none-match']) ? req.headers['if-none-match'][0] : req.headers['if-none-match'];
  if (typeof rawEtag === 'string' && rawEtag.trim().length > 0) {
    const candidates = rawEtag.split(',').map((item) => item.trim().replace(/^W\//, '').replace(/^"|"$/g, ''));
    if (candidates.includes('*') || candidates.includes(etag.replace(/^W\//, '').replace(/^"|"$/g, ''))) return true;
  }
  const rawSince = req.headers['if-modified-since'];
  if (typeof rawSince === 'string') {
    const since = Date.parse(rawSince);
    const modified = Math.floor(mtimeMs / 1000) * 1000;
    if (Number.isFinite(since) && since >= modified) return true;
  }
  return false;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** 干净 404 页：可见文字全部取自 content（不散落硬编码中文） */
function buildNotFoundPage(content) {
  const title = escapeHtml(content?.museum?.title ?? 'ink-museum');
  const enter = escapeHtml(content?.museum?.enter ?? 'home');
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>404 · ${title}</title>
<style>
  :root { color-scheme: light; }
  html, body { height: 100%; }
  body { margin: 0; display: grid; place-items: center; background: #f4f1ea; color: #26221c;
         font: 15px/1.8 "Noto Serif SC", "Songti SC", serif; }
  main { text-align: center; padding: 24px; }
  .code { margin: 0; font-size: 48px; letter-spacing: .12em; opacity: .28; }
  .brand { margin: 8px 0 20px; letter-spacing: .3em; opacity: .72; }
  a { color: inherit; text-decoration: none; border-bottom: 1px solid rgba(38,34,28,.4); padding-bottom: 2px; }
  a:hover { border-bottom-color: rgba(38,34,28,.9); }
</style>
</head>
<body>
<main>
  <p class="code">404</p>
  <p class="brand">${title}</p>
  <a href="/">${enter}</a>
</main>
</body>
</html>
`;
}

function isInside(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

/**
 * @param {{publicDir: string, content: any, logger?: Console}} options
 */
export function createStaticHandler({ publicDir, content, logger = console }) {
  const root = path.resolve(publicDir);
  const notFoundPage = buildNotFoundPage(content);
  let realRootPromise = null;

  async function getRealRoot() {
    if (realRootPromise === null) {
      realRootPromise = fsp.realpath(root).catch(() => root);
    }
    return realRootPromise;
  }

  function sendNotFound(req, res) {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Length', String(Buffer.byteLength(notFoundPage)));
    res.setHeader('Cache-Control', 'no-cache');
    if (req.method === 'HEAD') res.end();
    else res.end(notFoundPage);
  }

  function sendForbidden(req, res) {
    sendError(req, res, 403, 'forbidden', '路径越界');
  }

  /**
   * 返回 true 表示已处理。
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   * @param {string} pathname
   */
  async function serveStatic(req, res, pathname) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendError(req, res, 405, 'method_not_allowed', '静态资源只支持 GET/HEAD', { Allow: 'GET, HEAD' });
      return;
    }
    let decoded;
    try {
      decoded = decodeURIComponent(pathname);
    } catch {
      sendError(req, res, 400, 'bad_path', '路径编码无效');
      return;
    }
    if (decoded.includes(String.fromCharCode(0))) {
      sendError(req, res, 400, 'bad_path', '路径包含非法字符');
      return;
    }
    // 路径穿越单独返回 403（沿用既有语义）；白名单之外但非穿越的路径返回 404，不泄漏存在性
    if (decoded.includes('\\') || decoded.split('/').includes('..')) {
      sendForbidden(req, res);
      return;
    }
    let relative = decoded.startsWith('/') ? decoded : `/${decoded}`;
    if (relative === '/') relative = '/index.html';
    else if (relative === '/admin') relative = '/admin.html';
    else if (relative.endsWith('/')) relative = `${relative}index.html`;

    // 白名单之外一律 404（不泄漏 server/docs/tests/scripts/deploy/.env 等存在性）
    if (!isPublicPath(relative)) {
      sendNotFound(req, res);
      return;
    }

    const target = path.resolve(root, `.${relative}`);
    if (!isInside(root, target)) {
      sendForbidden(req, res);
      return;
    }

    let stat;
    try {
      stat = await fsp.stat(target);
    } catch (error) {
      if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) {
        sendNotFound(req, res);
        return;
      }
      throw error;
    }

    let filePath = target;
    if (stat.isDirectory()) {
      filePath = path.join(target, 'index.html');
      try {
        stat = await fsp.stat(filePath);
      } catch {
        sendNotFound(req, res);
        return;
      }
      if (!isInside(root, filePath)) {
        sendForbidden(req, res);
        return;
      }
    }
    if (!stat.isFile()) {
      sendNotFound(req, res);
      return;
    }

    // 防符号链接越界（只读校验；publicDir 内正常文件不受影响）
    try {
      const realRoot = await getRealRoot();
      const realTarget = await fsp.realpath(filePath);
      if (!isInside(realRoot, realTarget)) {
        sendForbidden(req, res);
        return;
      }
    } catch (error) {
      if (error && error.code === 'ENOENT') {
        sendNotFound(req, res);
        return;
      }
      throw error;
    }

    const extension = path.extname(filePath).toLowerCase();
    const mime = MIME_TYPES[extension] ?? 'application/octet-stream';
    const cacheControl = cacheControlFor(extension);
    const etag = `W/"${stat.size}-${Math.floor(stat.mtimeMs)}"`;
    const lastModified = new Date(Math.floor(stat.mtimeMs / 1000) * 1000).toUTCString();
    res.setHeader('ETag', etag);
    res.setHeader('Last-Modified', lastModified);
    res.setHeader('Cache-Control', cacheControl);
    if (isNotModified(req, etag, stat.mtimeMs)) {
      res.statusCode = 304;
      res.end();
      return;
    }
    const body = await fsp.readFile(filePath);
    res.statusCode = 200;
    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Length', String(body.length));
    if (req.method === 'HEAD') res.end();
    else res.end(body);
  }

  void logger;
  return serveStatic;
}